import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, Repository } from 'typeorm';
import { AuthUser } from '../auth/auth-user.entity.js';
import { CitiesService } from '../cities/cities.service.js';
import { AppError, ErrorCode } from '../common/errors.js';
import { TagsService } from '../tags/tags.service.js';
import { requirePurposeIfFiltering } from '../timeline/timeline.filters.js';
import { ElasticsearchVideoIndex } from './elasticsearch-video-index.js';
import { PostgresVideoIndex } from './postgres-video-index.js';
import type { VideoDocument } from './video-document.js';
import type { TagMode, VideoSearchQuery, VideoSort } from './video-index.js';
import { VIDEO_STORE, type VideoStore } from './video-store.js';

function page(limit?: string, offset?: string) {
  const l = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const o = Math.max(Number(offset) || 0, 0);
  return { limit: l, offset: o };
}

function orderByIds(docs: VideoDocument[], ids: string[]) {
  const map = new Map(docs.map((d) => [d.videoId, d]));
  return ids.map((id) => map.get(id)).filter(Boolean) as VideoDocument[];
}

function parseSort(raw?: string): VideoSort {
  const s = (raw ?? 'newest').trim().toLowerCase();
  if (s === 'newest' || s === 'liked' || s === 'viewed') return s;
  throw new AppError(ErrorCode.SEARCH_SORT_INVALID, HttpStatus.BAD_REQUEST);
}

function parseTagMode(raw?: string): TagMode {
  const m = (raw ?? 'ANY').trim().toUpperCase();
  if (m === 'ANY' || m === 'ALL') return m;
  throw new AppError(ErrorCode.TAG_MODE_INVALID, HttpStatus.BAD_REQUEST);
}

function parsePrice(raw?: string): number | undefined {
  if (raw == null || !String(raw).trim()) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return n;
}

@Injectable()
export class SearchService {
  private readonly logger = new Logger(SearchService.name);

  constructor(
    private readonly cities: CitiesService,
    private readonly tags: TagsService,
    private readonly elastic: ElasticsearchVideoIndex,
    private readonly postgresIndex: PostgresVideoIndex,
    @Inject(VIDEO_STORE) private readonly store: VideoStore,
    @InjectRepository(AuthUser)
    private readonly users: Repository<AuthUser>,
  ) {}

  /**
   * Unified bar: username advertisers + city suggestions + property listings.
   * Exact city match → Scylla/Postgres by cityId (no OpenSearch).
   * Free text → OpenSearch (or Postgres fallback) then hydrate.
   */
  async unified(q: string, limit?: string, offset?: string) {
    const term = q.trim();
    const { limit: l, offset: o } = page(limit, offset);
    if (!term) {
      return {
        users: [],
        usersTotal: 0,
        cities: [],
        videos: [],
        totalVideos: 0,
      };
    }

    const [userResult, cities, cityMatches] = await Promise.all([
      this.searchUsers(term, l, o),
      this.cities.autocomplete(term, l),
      this.cities.resolveSearchCities(term),
    ]);

    let videos: { items: VideoDocument[]; total: number };

    if (cityMatches.length === 1) {
      videos = await this.store.listByCity(cityMatches[0].id, {
        limit: l,
        offset: o,
      });
    } else {
      videos = await this.textSearch({ q: term, limit: l, offset: o });
    }

    return {
      users: userResult.items,
      usersTotal: userResult.total,
      cities,
      videos: videos.items.map(presentVideo),
      totalVideos: videos.total,
    };
  }

  async citiesAutocomplete(q: string, limit?: string) {
    const { limit: l } = page(limit, '0');
    return this.cities.autocomplete(q, l);
  }

  async tagsSuggest(q: string, limit?: string) {
    const { limit: l } = page(limit, '0');
    const items = await this.tags.suggest(q, l);
    return { items, total: items.length };
  }

  /** Keyed city feed → Scylla/Postgres directly (no OpenSearch). */
  async videosByCity(
    cityId: string,
    type?: string,
    limit?: string,
    offset?: string,
  ) {
    if (!cityId?.trim()) {
      throw new AppError(ErrorCode.CITY_NOT_FOUND, HttpStatus.BAD_REQUEST);
    }
    await this.cities.requireById(cityId);
    const { limit: l, offset: o } = page(limit, offset);
    const result = await this.store.listByCity(cityId, {
      propertyType: type?.trim() || undefined,
      limit: l,
      offset: o,
    });
    return {
      items: result.items.map(presentVideo),
      total: result.total,
      limit: l,
      offset: o,
    };
  }

  /** Keyed advertiser feed → Scylla/Postgres directly. */
  async videosByAdvertiser(
    advertiserId: string,
    type?: string,
    limit?: string,
    offset?: string,
  ) {
    if (!advertiserId?.trim()) {
      throw new AppError(ErrorCode.POST_FIELDS_REQUIRED, HttpStatus.BAD_REQUEST);
    }
    const { limit: l, offset: o } = page(limit, offset);
    const result = await this.store.listByAdvertiser(advertiserId, {
      propertyType: type?.trim() || undefined,
      limit: l,
      offset: o,
    });
    return {
      items: result.items.map(presentVideo),
      total: result.total,
      limit: l,
      offset: o,
    };
  }

  /** Keyed property-type feed → Scylla/Postgres directly. */
  async videosByPropertyType(
    type: string,
    limit?: string,
    offset?: string,
  ) {
    if (!type?.trim()) {
      throw new AppError(ErrorCode.POST_FIELDS_REQUIRED, HttpStatus.BAD_REQUEST);
    }
    const { limit: l, offset: o } = page(limit, offset);
    const result = await this.store.listByPropertyType(type.trim(), {
      limit: l,
      offset: o,
    });
    return {
      items: result.items.map(presentVideo),
      total: result.total,
      limit: l,
      offset: o,
    };
  }

  /**
   * Tag / price / sort search. Combines with city + property type when present.
   * OpenSearch first → hydrate Scylla/Postgres; Postgres fallback.
   */
  async videosFiltered(input: {
    tags?: string[];
    tagMode?: string;
    cityId?: string;
    type?: string;
    purpose?: string;
    minPrice?: string;
    maxPrice?: string;
    sort?: string;
    limit?: string;
    offset?: string;
  }) {
    const { limit: l, offset: o } = page(input.limit, input.offset);
    const tagMode = parseTagMode(input.tagMode);
    const sort = parseSort(input.sort);
    const tags = (input.tags ?? [])
      .map((t) => this.tags.normalizeSlug(t))
      .filter(Boolean);
    const purpose = requirePurposeIfFiltering({
      purpose: input.purpose,
      type: input.type,
      cityId: input.cityId,
      minPrice: input.minPrice,
      maxPrice: input.maxPrice,
    });

    if (input.cityId?.trim()) {
      await this.cities.requireById(input.cityId.trim());
    }

    const chipTags = tags.length
      ? await Promise.all(
          tags.map(async (slug) => {
            const hit = await this.tags.suggest(slug, 5);
            return (
              hit.find((t) => t.slug === slug) ?? {
                id: slug,
                slug,
                nameEn: slug,
                nameAr: slug,
                usageCount: 0,
              }
            );
          }),
        )
      : [];

    const query: VideoSearchQuery = {
      tags,
      tagMode,
      cityId: input.cityId?.trim() || undefined,
      propertyType: input.type?.trim() || undefined,
      purpose,
      minPrice: parsePrice(input.minPrice),
      maxPrice: parsePrice(input.maxPrice),
      sort,
      limit: l,
      offset: o,
    };

    // Purpose filter lives on Postgres adType until OpenSearch docs are reindexed.
    const result = purpose
      ? await this.postgresIndex.search(query)
      : await this.textSearch(query);
    return {
      items: result.items.map(presentVideo),
      total: result.total,
      limit: l,
      offset: o,
      tagMode,
      sort,
      purpose: purpose ?? null,
      tags: chipTags,
    };
  }

  /** Single post by id → Scylla/Postgres directly. */
  async videoById(id: string) {
    if (!id?.trim()) {
      throw new AppError(ErrorCode.POST_NOT_FOUND, HttpStatus.BAD_REQUEST);
    }
    const [doc] = await this.store.getByIds([id.trim()]);
    if (!doc) {
      throw new AppError(ErrorCode.POST_NOT_FOUND, HttpStatus.NOT_FOUND);
    }
    return presentVideoDetail(doc);
  }

  /** Free-text / filter search → OpenSearch IDs → hydrate from Scylla/Postgres. */
  private async textSearch(
    query: VideoSearchQuery,
  ): Promise<{ items: VideoDocument[]; total: number }> {
    if (this.elastic.enabled()) {
      try {
        const { ids, total } = await this.elastic.searchIds(query);
        if (!ids.length) return { items: [], total };
        const docs = await this.store.getByIds(ids);
        return { items: orderByIds(docs, ids), total };
      } catch (err) {
        this.logger.warn(`OpenSearch failed, using Postgres: ${String(err)}`);
      }
    }

    return this.postgresIndex.search(query);
  }

  private async searchUsers(term: string, limit: number, offset: number) {
    const [items, total] = await this.users.findAndCount({
      where: {
        isAdvertiser: true,
        status: 'ACTIVE',
        username: ILike(`%${term}%`),
      },
      order: { username: 'ASC' },
      take: limit,
      skip: offset,
    });
    return {
      items: items.map((u) => ({
        id: u.id,
        username: u.username,
        isAdvertiser: u.isAdvertiser,
      })),
      total,
    };
  }
}

function presentVideo(v: VideoDocument) {
  return {
    videoId: v.videoId,
    postId: v.postId,
    title: v.title,
    thumbnailUrl: v.thumbnailUrl,
    cityId: v.cityId,
    city: v.cityNameEn,
    cityAr: v.cityNameAr,
    district: v.district,
    price: v.price,
    propertyType: v.propertyType,
    advertiserId: v.advertiserId,
    advertiserUsername: v.advertiserUsername,
    likeCount: v.likeCount ?? 0,
    commentCount: v.commentCount ?? 0,
    viewCount: v.viewCount ?? 0,
    tags: v.tags ?? [],
  };
}

function presentVideoDetail(v: VideoDocument) {
  return {
    ...presentVideo(v),
    description: v.description,
    media: v.media,
    publishedAt: v.publishedAt,
    status: v.status,
  };
}
