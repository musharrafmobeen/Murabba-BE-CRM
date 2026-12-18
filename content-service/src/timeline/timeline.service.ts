import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, type SelectQueryBuilder, Repository } from 'typeorm';
import { AuthUser } from '../auth/auth-user.entity.js';
import { CitiesService } from '../cities/cities.service.js';
import { AppError, ErrorCode, getCopy } from '../common/errors.js';
import { VideoComment } from '../comments/comment.entity.js';
import { VideoLike } from '../likes/video-like.entity.js';
import { thumbnailUrlFor } from '../posts/media-url.js';
import { PostMedia } from '../posts/post-media.entity.js';
import { Post } from '../posts/post.entity.js';
import { FollowLink } from './follow-link.entity.js';
import { TimelineViewerContext } from './timeline-viewer-context.entity.js';
import {
  PURPOSE_AD_TYPES,
  areaToSqm,
  filterCatalog,
  parseAreaBound,
  parseAreaUnit,
  parsePriceBound,
  purposeFromAdType,
  requirePurposeIfFiltering,
  type AreaUnit,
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
  /** Mandatory when using type/price/area filters: RENT | BUY */
  purpose?: string;
  /** Property type (apartment, villa, …) */
  type?: string;
  minPrice?: string;
  maxPrice?: string;
  minArea?: string;
  maxArea?: string;
  /** SQM (default) or SQFT */
  areaUnit?: string;
  lat?: string;
  lng?: string;
  deviceId?: string;
};

type ListingFilters = {
  purpose?: Purpose;
  cityId?: string;
  type?: string;
  minPrice?: number;
  maxPrice?: number;
  minAreaSqm?: number;
  maxAreaSqm?: number;
  areaUnit?: AreaUnit;
  minArea?: number;
  maxArea?: number;
};

type ViewerLocation = {
  lat: number;
  lng: number;
  source: 'request' | 'saved';
};

const DEVICE_ID_PATTERN = /^[A-Za-z0-9._-]{8,128}$/;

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
    @InjectRepository(TimelineViewerContext)
    private readonly viewerContext: Repository<TimelineViewerContext>,
    private readonly cities: CitiesService,
  ) {}

  filtersMeta() {
    return filterCatalog();
  }

  async feed(user: AuthUser | undefined, query: TimelineQuery) {
    const tab = parseTab(query.tab);
    const location = await this.resolveViewerLocation(user, query);
    if (tab === 'following') {
      if (!user) {
        throw new AppError(
          ErrorCode.TIMELINE_LOGIN_REQUIRED,
          HttpStatus.UNAUTHORIZED,
        );
      }
      return this.followingFeed(user, query, location);
    }
    return this.publicFeed(query, location);
  }

  private async publicFeed(
    query: TimelineQuery,
    location: ViewerLocation | null,
  ) {
    const { limit, offset } = page(query.limit, query.offset);
    const exclude = parseExclude(query.exclude);
    const showAll = isTruthy(query.showAll);
    const q = query.q?.trim() || undefined;
    const filters = await this.resolveListingFilters(query);
    const rankByLocation = Boolean(location && !q && !filters.cityId);

    if (rankByLocation && location) {
      const qb = this.basePublishedQb();
      this.applyListingFilters(qb, filters);
      if (!showAll && exclude.length) {
        qb.andWhere('p.id NOT IN (:...exclude)', { exclude });
      }
      this.applyLocationOrder(qb, location);
      const total = await qb.clone().getCount();
      const rows = await qb.skip(offset).take(limit).getMany();
      const items = await this.presentMany(rows);
      return presentPage({
        tab: 'public',
        items,
        total,
        limit,
        offset,
        filters,
        location,
        emptyKey: filters.purpose ? 'TIMELINE_FILTER_EMPTY' : 'TIMELINE_EMPTY',
      });
    }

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
      location,
      emptyKey: filters.purpose ? 'TIMELINE_FILTER_EMPTY' : 'TIMELINE_EMPTY',
    });
  }

  private async followingFeed(
    user: AuthUser,
    query: TimelineQuery,
    location: ViewerLocation | null,
  ) {
    const { limit, offset } = page(query.limit, query.offset);
    const exclude = parseExclude(query.exclude);
    const showAll = isTruthy(query.showAll);
    const filters = await this.resolveListingFilters(query);
    const q = query.q?.trim() || undefined;
    const rankByLocation = Boolean(location && !q && !filters.cityId);

    const advertiserIds = await this.activeFollowedAdvertiserIds(user.id);
    if (!advertiserIds.length) {
      return presentPage({
        tab: 'following',
        items: [],
        total: 0,
        limit,
        offset,
        filters,
        location,
        emptyKey: 'TIMELINE_FOLLOWING_EMPTY',
      });
    }

    const qb = this.basePublishedQb().andWhere(
      'p.advertiserId IN (:...advertiserIds)',
      { advertiserIds },
    );
    this.applyListingFilters(qb, filters);
    if (q) {
      const pattern = `%${q}%`;
      qb.andWhere(
        `(p.description ILIKE :pattern OR p.propertyType ILIKE :pattern OR p.district ILIKE :pattern OR p.city ILIKE :pattern)`,
        { pattern },
      );
    }
    if (!showAll && exclude.length) {
      qb.andWhere('p.id NOT IN (:...exclude)', { exclude });
    }
    if (rankByLocation && location) {
      this.applyLocationOrder(qb, location);
    } else {
      qb.orderBy('p.publishedAt', 'DESC');
    }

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
      location,
      emptyKey: filters.purpose
        ? 'TIMELINE_FILTER_EMPTY'
        : 'TIMELINE_FOLLOWING_EMPTY',
    });
  }

  /** Keep follows only for ACTIVE advertisers; drop stale rows. */
  private async activeFollowedAdvertiserIds(followerId: string) {
    const links = await this.follows.find({
      where: { followerId },
      select: { followingId: true },
    });
    const followingIds = [...new Set(links.map((l) => l.followingId))];
    if (!followingIds.length) return [];

    const followed = await this.users.find({
      where: { id: In(followingIds) },
      select: { id: true, isAdvertiser: true, status: true },
    });
    const advertiserIds = followed
      .filter((u) => u.isAdvertiser && u.status === 'ACTIVE')
      .map((u) => u.id);
    const stale = followingIds.filter((id) => !advertiserIds.includes(id));
    if (stale.length) {
      await this.follows.delete({
        followerId,
        followingId: In(stale),
      });
    }
    return advertiserIds;
  }

  private async resolveListingFilters(
    query: TimelineQuery,
  ): Promise<ListingFilters> {
    const purpose = requirePurposeIfFiltering({
      purpose: query.purpose,
      type: query.type,
      cityId: query.cityId,
      minPrice: query.minPrice,
      maxPrice: query.maxPrice,
      minArea: query.minArea,
      maxArea: query.maxArea,
    });
    const cityId = query.cityId?.trim() || undefined;
    if (cityId) {
      await this.cities.requireById(cityId);
    }
    const minPrice = parsePriceBound(query.minPrice);
    const maxPrice = parsePriceBound(query.maxPrice);
    if (minPrice != null && maxPrice != null && minPrice > maxPrice) {
      throw new AppError(ErrorCode.FILTER_PRICE_INVALID, HttpStatus.BAD_REQUEST);
    }
    const areaUnit = parseAreaUnit(query.areaUnit);
    const minArea = parseAreaBound(query.minArea);
    const maxArea = parseAreaBound(query.maxArea);
    if (minArea != null && maxArea != null && minArea > maxArea) {
      throw new AppError(ErrorCode.FILTER_AREA_INVALID, HttpStatus.BAD_REQUEST);
    }
    const type = query.type?.trim().toLowerCase() || undefined;
    return {
      purpose,
      cityId,
      type,
      minPrice,
      maxPrice,
      minArea,
      maxArea,
      areaUnit: minArea != null || maxArea != null ? areaUnit : undefined,
      minAreaSqm: minArea != null ? areaToSqm(minArea, areaUnit) : undefined,
      maxAreaSqm: maxArea != null ? areaToSqm(maxArea, areaUnit) : undefined,
    };
  }

  private applyListingFilters(
    qb: SelectQueryBuilder<Post>,
    filters: ListingFilters,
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
    if (filters.minAreaSqm != null) {
      qb.andWhere('p."areaSqm"::numeric >= :minAreaSqm', {
        minAreaSqm: filters.minAreaSqm,
      });
    }
    if (filters.maxAreaSqm != null) {
      qb.andWhere('p."areaSqm"::numeric <= :maxAreaSqm', {
        maxAreaSqm: filters.maxAreaSqm,
      });
    }
  }

  private applyLocationOrder(
    qb: SelectQueryBuilder<Post>,
    location: ViewerLocation,
  ) {
    qb.addSelect(
      `CASE WHEN p.latitude IS NULL OR p.longitude IS NULL THEN 1 ELSE 0 END`,
      'no_geo',
    );
    qb.addSelect(
      `(
        6371 * acos(
          LEAST(1, GREATEST(-1,
            cos(radians(:viewerLat)) * cos(radians(CAST(p.latitude AS float)))
            * cos(radians(CAST(p.longitude AS float)) - radians(:viewerLng))
            + sin(radians(:viewerLat)) * sin(radians(CAST(p.latitude AS float)))
          ))
        )
      )`,
      'distance_km',
    );
    qb.setParameters({ viewerLat: location.lat, viewerLng: location.lng });
    qb.orderBy('no_geo', 'ASC')
      .addOrderBy('distance_km', 'ASC')
      .addOrderBy('p.publishedAt', 'DESC');
  }

  private async resolveViewerLocation(
    user: AuthUser | undefined,
    query: TimelineQuery,
  ): Promise<ViewerLocation | null> {
    const deviceId = parseDeviceId(query.deviceId);
    const latRaw = query.lat?.trim();
    const lngRaw = query.lng?.trim();
    if ((latRaw && !lngRaw) || (!latRaw && lngRaw)) {
      throw new AppError(
        ErrorCode.TIMELINE_LOCATION_INVALID,
        HttpStatus.BAD_REQUEST,
      );
    }

    if (latRaw && lngRaw) {
      const lat = parseCoord(latRaw, 'lat');
      const lng = parseCoord(lngRaw, 'lng');
      await this.saveViewerLocation(user, deviceId, lat, lng, query.cityId);
      return { lat, lng, source: 'request' };
    }

    const saved = await this.loadViewerLocation(user, deviceId);
    return saved;
  }

  private async saveViewerLocation(
    user: AuthUser | undefined,
    deviceId: string | undefined,
    lat: number,
    lng: number,
    cityId?: string,
  ) {
    const keys: string[] = [];
    if (user) keys.push(`user:${user.id}`);
    if (deviceId) keys.push(`device:${deviceId}`);
    if (!keys.length) return;

    const city = cityId?.trim() || null;
    for (const viewerKey of keys) {
      const existing = await this.viewerContext.findOne({
        where: { viewerKey },
      });
      if (existing) {
        existing.latitude = String(lat);
        existing.longitude = String(lng);
        if (city) existing.cityId = city;
        await this.viewerContext.save(existing);
      } else {
        await this.viewerContext.save(
          this.viewerContext.create({
            viewerKey,
            latitude: String(lat),
            longitude: String(lng),
            cityId: city,
          }),
        );
      }
    }
  }

  private async loadViewerLocation(
    user: AuthUser | undefined,
    deviceId: string | undefined,
  ): Promise<ViewerLocation | null> {
    const keys: string[] = [];
    if (user) keys.push(`user:${user.id}`);
    else if (deviceId) keys.push(`device:${deviceId}`);
    if (!keys.length) return null;

    const row = await this.viewerContext.findOne({
      where: { viewerKey: keys[0] },
    });
    if (!row?.latitude || !row?.longitude) return null;
    const lat = Number(row.latitude);
    const lng = Number(row.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return { lat, lng, source: 'saved' };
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
    const cityIds = [
      ...new Set(rows.map((r) => r.cityId).filter(Boolean)),
    ] as string[];

    const [mediaRows, likeRows, commentRows, users, cities] = await Promise.all([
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
        select: { id: true, username: true, isAdvertiser: true, status: true },
      }),
      this.cities.findByIds(cityIds),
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
    const userById = new Map(users.map((u) => [u.id, u]));
    const cityById = new Map(cities.map((c) => [c.id, c]));

    return rows.map((p) => {
      const media = mediaByPost.get(p.id) ?? [];
      const thumbnailUrl = thumbnailUrlFor(p.coverMediaId, media);
      const author = userById.get(p.advertiserId);
      const isAdvertiser = Boolean(
        author?.isAdvertiser && author.status === 'ACTIVE',
      );
      const city = p.cityId ? cityById.get(p.cityId) : undefined;
      return {
        videoId: p.id,
        postId: p.id,
        title: p.description?.slice(0, 120) || p.propertyType || 'Property',
        description: p.description,
        thumbnailUrl,
        cityId: p.cityId,
        city: city?.nameEn ?? p.city,
        cityAr: city?.nameAr ?? p.city,
        district: p.district,
        price: p.price == null ? null : Number(p.price),
        areaSqm: p.areaSqm == null ? null : Number(p.areaSqm),
        propertyType: p.propertyType,
        purpose: purposeFromAdType(p.adType),
        adType: p.adType,
        advertiserId: p.advertiserId,
        advertiserUsername: author?.username ?? '',
        advertiserIsAdvertiser: isAdvertiser,
        canFollow: isAdvertiser,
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

function parseDeviceId(raw?: string): string | undefined {
  const v = raw?.trim();
  if (!v) return undefined;
  if (!DEVICE_ID_PATTERN.test(v)) {
    throw new AppError(ErrorCode.TIMELINE_DEVICE_INVALID, HttpStatus.BAD_REQUEST);
  }
  return v;
}

function parseCoord(raw: string, kind: 'lat' | 'lng'): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    throw new AppError(
      ErrorCode.TIMELINE_LOCATION_INVALID,
      HttpStatus.BAD_REQUEST,
    );
  }
  if (kind === 'lat' && (n < -90 || n > 90)) {
    throw new AppError(
      ErrorCode.TIMELINE_LOCATION_INVALID,
      HttpStatus.BAD_REQUEST,
    );
  }
  if (kind === 'lng' && (n < -180 || n > 180)) {
    throw new AppError(
      ErrorCode.TIMELINE_LOCATION_INVALID,
      HttpStatus.BAD_REQUEST,
    );
  }
  return n;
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

function presentPage<T>(input: {
  tab: TimelineTab;
  items: T[];
  total: number;
  limit: number;
  offset: number;
  filters?: ListingFilters;
  location?: ViewerLocation | null;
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
  const filters = input.filters
    ? {
        purpose: input.filters.purpose ?? null,
        cityId: input.filters.cityId ?? null,
        type: input.filters.type ?? null,
        minPrice: input.filters.minPrice ?? null,
        maxPrice: input.filters.maxPrice ?? null,
        minArea: input.filters.minArea ?? null,
        maxArea: input.filters.maxArea ?? null,
        areaUnit: input.filters.areaUnit ?? null,
      }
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
    filters,
    location: input.location ?? null,
    empty,
  };
}
