import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, type SelectQueryBuilder, Repository } from 'typeorm';
import { AuthUser } from '../auth/auth-user.entity.js';
import { CitiesService } from '../cities/cities.service.js';
import { AppError, ErrorCode, getCopy } from '../common/errors.js';
import { VideoComment } from '../comments/comment.entity.js';
import { VideoLike } from '../likes/video-like.entity.js';
import { PostMedia } from '../posts/post-media.entity.js';
import { Post } from '../posts/post.entity.js';
import { FollowLink } from './follow-link.entity.js';
import {
  PURPOSE_AD_TYPES,
  filterCatalog,
  parsePriceBound,
  requirePurposeIfFiltering,
  type Purpose,
} from './timeline.filters.js';
import {
  TIMELINE_MAX_PAGE,
  TIMELINE_PAGE_SIZE,
  TIMELINE_PRELOAD_AT,
} from './timeline.constants.js';

export type TimelineTab = 'public' | 'following';

export type TimelineQuery = {
  tab?: string;
  limit?: string;
  offset?: string;
  cityId?: string;
  q?: string;
  exclude?: string;
  showAll?: string;
  /** Mandatory when using optional filters: RENT | BUY */
  purpose?: string;
  /** Property type (apartment, villa, …) */
  type?: string;
  minPrice?: string;
  maxPrice?: string;
};

@Injectable()
export class TimelineService {
  constructor(
    @InjectRepository(Post)
    private readonly posts: Repository<Post>,
    @InjectRepository(PostMedia)
    private readonly media: Repository<PostMedia>,
    @InjectRepository(FollowLink)
    private readonly follows: Repository<FollowLink>,
    @InjectRepository(VideoLike)
    private readonly likes: Repository<VideoLike>,
    @InjectRepository(VideoComment)
    private readonly comments: Repository<VideoComment>,
    @InjectRepository(AuthUser)
    private readonly users: Repository<AuthUser>,
    private readonly cities: CitiesService,
  ) {}

  filtersMeta() {
    return filterCatalog();
  }

  async feed(user: AuthUser | undefined, query: TimelineQuery) {
    const tab = parseTab(query.tab);
    if (tab === 'following') {
      if (!user) {
        throw new AppError(
          ErrorCode.TIMELINE_LOGIN_REQUIRED,
          HttpStatus.UNAUTHORIZED,
        );
      }
      return this.followingFeed(user, query);
    }
    return this.publicFeed(query);
  }

  private async publicFeed(query: TimelineQuery) {
    const { limit, offset } = page(query.limit, query.offset);
    const exclude = parseExclude(query.exclude);
    const showAll = isTruthy(query.showAll);
    const q = query.q?.trim() || undefined;
    const filters = await this.resolveListingFilters(query);

    const window = Math.min(limit * 4, 80);
    const freshQb = this.basePublishedQb();
    const hotQb = this.basePublishedQb();
    this.applyListingFilters(freshQb, filters);
    this.applyListingFilters(hotQb, filters);

    if (q) {
      const pattern = `%${q}%`;
      const textFilter = `(p.description ILIKE :pattern OR p.propertyType ILIKE :pattern OR p.district ILIKE :pattern OR p.city ILIKE :pattern)`;
      freshQb.andWhere(textFilter, { pattern });
      hotQb.andWhere(textFilter, { pattern });
    }
    if (!showAll && exclude.length) {
      freshQb.andWhere('p.id NOT IN (:...exclude)', { exclude });
      hotQb.andWhere('p.id NOT IN (:...exclude)', { exclude });
    }

    freshQb.orderBy('p.publishedAt', 'DESC').take(window);
    hotQb
      .addSelect(
        `(SELECT COUNT(*)::int FROM video_likes vl WHERE vl."videoId" = p.id)`,
        'like_sort',
      )
      .orderBy('like_sort', 'DESC')
      .addOrderBy('p.publishedAt', 'DESC')
      .take(window);

    const [freshRows, hotRows] = await Promise.all([
      freshQb.getMany(),
      hotQb.getMany(),
    ]);

    const mixed = interleaveUnique(freshRows, hotRows);
    const total = mixed.length;
    const pageRows = mixed.slice(offset, offset + limit);
    const items = await this.presentMany(pageRows);

    return presentPage({
      tab: 'public',
      items,
      total,
      limit,
      offset,
      filters,
      emptyKey: filters.purpose ? 'TIMELINE_FILTER_EMPTY' : 'TIMELINE_EMPTY',
    });
  }

  private async followingFeed(user: AuthUser, query: TimelineQuery) {
    const { limit, offset } = page(query.limit, query.offset);
    const exclude = parseExclude(query.exclude);
    const showAll = isTruthy(query.showAll);
    const filters = await this.resolveListingFilters(query);

    const links = await this.follows.find({
      where: { followerId: user.id },
      select: { followingId: true },
    });
    const advertiserIds = [...new Set(links.map((l) => l.followingId))];
    if (!advertiserIds.length) {
      return presentPage({
        tab: 'following',
        items: [],
        total: 0,
        limit,
        offset,
        filters,
        emptyKey: 'TIMELINE_FOLLOWING_EMPTY',
      });
    }

    const qb = this.basePublishedQb().andWhere(
      'p.advertiserId IN (:...advertiserIds)',
      { advertiserIds },
    );
    this.applyListingFilters(qb, filters);
    if (!showAll && exclude.length) {
      qb.andWhere('p.id NOT IN (:...exclude)', { exclude });
    }
    qb.orderBy('p.publishedAt', 'DESC');

    const total = await qb.clone().getCount();
    const rows = await qb.skip(offset).take(limit).getMany();
    const items = await this.presentMany(rows);

    return presentPage({
      tab: 'following',
      items,
      total,
      limit,
      offset,
      filters,
      emptyKey: filters.purpose
        ? 'TIMELINE_FILTER_EMPTY'
        : 'TIMELINE_FOLLOWING_EMPTY',
    });
  }

  private async resolveListingFilters(query: TimelineQuery) {
    const purpose = requirePurposeIfFiltering({
      purpose: query.purpose,
      type: query.type,
      cityId: query.cityId,
      minPrice: query.minPrice,
      maxPrice: query.maxPrice,
    });
    const cityId = query.cityId?.trim() || undefined;
    if (cityId) {
      await this.cities.requireById(cityId);
    }
    const minPrice = parsePriceBound(query.minPrice);
    const maxPrice = parsePriceBound(query.maxPrice);
    if (
      minPrice != null &&
      maxPrice != null &&
      minPrice > maxPrice
    ) {
      throw new AppError(ErrorCode.FILTER_PRICE_INVALID, HttpStatus.BAD_REQUEST);
    }
    const type = query.type?.trim().toLowerCase() || undefined;
    return { purpose, cityId, type, minPrice, maxPrice };
  }

  private applyListingFilters(
    qb: SelectQueryBuilder<Post>,
    filters: {
      purpose?: Purpose;
      cityId?: string;
      type?: string;
      minPrice?: number;
      maxPrice?: number;
    },
  ) {
    if (filters.cityId) {
      qb.andWhere('p.cityId = :cityId', { cityId: filters.cityId });
    }
    if (filters.type) {
      qb.andWhere('LOWER(p.propertyType) = :type', { type: filters.type });
    }
    if (filters.purpose) {
      const adTypes = PURPOSE_AD_TYPES[filters.purpose];
      qb.andWhere('LOWER(COALESCE(p.adType, \'\')) IN (:...adTypes)', {
        adTypes,
      });
    }
    if (filters.minPrice != null) {
      qb.andWhere('p.price::numeric >= :minPrice', {
        minPrice: filters.minPrice,
      });
    }
    if (filters.maxPrice != null) {
      qb.andWhere('p.price::numeric <= :maxPrice', {
        maxPrice: filters.maxPrice,
      });
    }
  }

  private basePublishedQb() {
    return this.posts
      .createQueryBuilder('p')
      .where('p.status = :status', { status: 'PUBLISHED' })
      .andWhere('p.cityId IS NOT NULL');
  }

  private async presentMany(rows: Post[]) {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const advertisers = [...new Set(rows.map((r) => r.advertiserId))];

    const [mediaRows, likeRows, commentRows, users] = await Promise.all([
      this.media.find({
        where: { postId: In(ids) },
        order: { sortOrder: 'ASC' },
      }),
      this.likes.find({ where: { videoId: In(ids) } }),
      this.comments.find({
        where: { videoId: In(ids), status: 'ACTIVE', deletedAt: IsNull() },
        select: { videoId: true },
      }),
      this.users.find({
        where: { id: In(advertisers) },
        select: { id: true, username: true },
      }),
    ]);

    const mediaByPost = new Map<string, PostMedia[]>();
    for (const m of mediaRows) {
      const list = mediaByPost.get(m.postId) ?? [];
      list.push(m);
      mediaByPost.set(m.postId, list);
    }
    const likeCount = new Map<string, number>();
    for (const l of likeRows) {
      likeCount.set(l.videoId, (likeCount.get(l.videoId) ?? 0) + 1);
    }
    const commentCount = new Map<string, number>();
    for (const c of commentRows) {
      commentCount.set(c.videoId, (commentCount.get(c.videoId) ?? 0) + 1);
    }
    const usernameById = new Map(users.map((u) => [u.id, u.username]));

    return rows.map((p) => {
      const media = mediaByPost.get(p.id) ?? [];
      let thumbnailUrl: string | null = null;
      if (p.coverMediaId) {
        const cover = media.find((m) => m.id === p.coverMediaId);
        if (cover) thumbnailUrl = `/uploads/${cover.path}`;
      }
      if (!thumbnailUrl && media[0]) {
        thumbnailUrl = `/uploads/${media[0].path}`;
      }
      return {
        videoId: p.id,
        postId: p.id,
        title: p.description?.slice(0, 120) || p.propertyType || 'Property',
        description: p.description,
        thumbnailUrl,
        cityId: p.cityId,
        city: p.city,
        district: p.district,
        price: p.price == null ? null : Number(p.price),
        propertyType: p.propertyType,
        purpose: purposeFromAdType(p.adType),
        adType: p.adType,
        advertiserId: p.advertiserId,
        advertiserUsername: usernameById.get(p.advertiserId) ?? '',
        likeCount: likeCount.get(p.id) ?? 0,
        commentCount: commentCount.get(p.id) ?? 0,
        viewCount: p.viewCount ?? 0,
        publishedAt: (p.publishedAt ?? p.createdAt).toISOString(),
        media: media.map((m) => ({
          id: m.id,
          kind: m.kind,
          url: `/uploads/${m.path}`,
          sortOrder: m.sortOrder,
        })),
      };
    });
  }
}

function purposeFromAdType(adType: string | null): Purpose | null {
  if (!adType) return null;
  const v = adType.trim().toLowerCase();
  if (PURPOSE_AD_TYPES.RENT.includes(v)) return 'RENT';
  if (PURPOSE_AD_TYPES.BUY.includes(v)) return 'BUY';
  return null;
}

function parseTab(raw?: string): TimelineTab {
  const t = (raw ?? 'public').trim().toLowerCase();
  if (t === 'public' || t === 'following') return t;
  throw new AppError(ErrorCode.TIMELINE_TAB_INVALID, HttpStatus.BAD_REQUEST);
}

function page(limit?: string, offset?: string) {
  const l = Math.min(
    Math.max(Number(limit) || TIMELINE_PAGE_SIZE, 1),
    TIMELINE_MAX_PAGE,
  );
  const o = Math.max(Number(offset) || 0, 0);
  return { limit: l, offset: o };
}

function parseExclude(raw?: string): string[] {
  if (!raw?.trim()) return [];
  return [
    ...new Set(
      raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ].slice(0, 200);
}

function isTruthy(raw?: string) {
  if (!raw) return false;
  const v = raw.trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'yes';
}

function interleaveUnique(fresh: Post[], hot: Post[]): Post[] {
  const seen = new Set<string>();
  const out: Post[] = [];
  let i = 0;
  let j = 0;
  let takeFresh = true;
  while (i < fresh.length || j < hot.length) {
    if (takeFresh && i < fresh.length) {
      const p = fresh[i++];
      if (!seen.has(p.id)) {
        seen.add(p.id);
        out.push(p);
      }
    } else if (j < hot.length) {
      const p = hot[j++];
      if (!seen.has(p.id)) {
        seen.add(p.id);
        out.push(p);
      }
    } else if (i < fresh.length) {
      const p = fresh[i++];
      if (!seen.has(p.id)) {
        seen.add(p.id);
        out.push(p);
      }
    }
    takeFresh = !takeFresh;
  }
  return out;
}

function presentPage(input: {
  tab: TimelineTab;
  items: unknown[];
  total: number;
  limit: number;
  offset: number;
  filters?: {
    purpose?: Purpose;
    cityId?: string;
    type?: string;
    minPrice?: number;
    maxPrice?: number;
  };
  emptyKey?:
    | 'TIMELINE_EMPTY'
    | 'TIMELINE_FOLLOWING_EMPTY'
    | 'TIMELINE_FILTER_EMPTY';
}) {
  const nextOffset = input.offset + input.items.length;
  const hasMore = nextOffset < input.total;
  const empty =
    input.items.length === 0
      ? getCopy(input.emptyKey ?? 'TIMELINE_EMPTY')
      : null;
  return {
    tab: input.tab,
    items: input.items,
    total: input.total,
    limit: input.limit,
    offset: input.offset,
    nextOffset,
    hasMore,
    preloadAt: TIMELINE_PRELOAD_AT,
    pageSizeHint: TIMELINE_PAGE_SIZE,
    filters: input.filters ?? null,
    empty,
  };
}
