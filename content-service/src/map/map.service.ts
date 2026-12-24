import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type SelectQueryBuilder, Repository } from 'typeorm';
import { AuthUser } from '../auth/auth-user.entity.js';
import { AppError, ErrorCode, getCopy } from '../common/errors.js';
import { thumbnailUrlFor } from '../posts/media-url.js';
import { PostMedia } from '../posts/post-media.entity.js';
import { Post } from '../posts/post.entity.js';
import {
  PURPOSE_AD_TYPES,
  filterCatalog,
  parsePriceBound,
  parsePurpose,
  purposeFromAdType,
  type Purpose,
} from '../timeline/timeline.filters.js';
import {
  MAP_ACTIVITY_WINDOW_HOURS,
  MAP_CLUSTER_PRECISION,
  MAP_HOTSPOT_LIMIT,
  MAP_VIDEO_MAX_PAGE,
  MAP_VIDEO_PAGE_SIZE,
} from './map.constants.js';

export type MapQuery = {
  minLat?: string;
  maxLat?: string;
  minLng?: string;
  maxLng?: string;
  purpose?: string;
  type?: string;
  minPrice?: string;
  maxPrice?: string;
  /** Inclusive ISO date/datetime — posts published on or after. */
  postedAfter?: string;
  /** Inclusive ISO date/datetime — posts published on or before. */
  postedBefore?: string;
  /** Optional grid precision override (2–6). */
  precision?: string;
  limit?: string;
  offset?: string;
  /** When opening a single hotspot: center lat/lng (uses cluster cell). */
  lat?: string;
  lng?: string;
};

type BBox = {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
};

type MapFilters = {
  purpose?: Purpose;
  type?: string;
  minPrice?: number;
  maxPrice?: number;
  postedAfter?: Date;
  postedBefore?: Date;
};

type HotspotBucket = {
  key: string;
  lat: number;
  lng: number;
  posts: Post[];
};

@Injectable()
export class MapService {
  constructor(
    @InjectRepository(Post)
    private readonly posts: Repository<Post>,
    @InjectRepository(PostMedia)
    private readonly media: Repository<PostMedia>,
    @InjectRepository(AuthUser)
    private readonly users: Repository<AuthUser>,
  ) {}

  filtersMeta() {
    return {
      ...filterCatalog(),
      labels: {
        browse: getCopy('MAP_BROWSE'),
        empty: getCopy('MAP_EMPTY'),
        priceRange: getCopy('MAP_PRICE_RANGE'),
        propertyType: getCopy('MAP_PROPERTY_TYPE'),
        datePosted: getCopy('MAP_DATE_POSTED'),
        activityTitle: getCopy('MAP_ACTIVITY_TITLE'),
        activityEmpty: getCopy('MAP_ACTIVITY_EMPTY'),
        activityUpdated: getCopy('MAP_ACTIVITY_UPDATED'),
        activityWindow: getCopy('MAP_ACTIVITY_WINDOW'),
      },
      datePosted: true,
      hotspotLimit: MAP_HOTSPOT_LIMIT,
      activityWindowHours: MAP_ACTIVITY_WINDOW_HOURS,
    };
  }

  async hotspots(query: MapQuery) {
    const bbox = parseBBox(query);
    const filters = parseMapFilters(query);
    const precision = parsePrecision(query.precision);
    const collection = await this.clusterViewport(bbox, filters, precision, true);
    const empty = collection.features.length === 0 ? getCopy('MAP_EMPTY') : undefined;

    return {
      ...collection,
      bbox,
      filters: presentFilters(filters),
      empty,
    };
  }

  /**
   * Live heat map: published videos from the past 24 hours only.
   * No browse filters. Older videos drop off automatically.
   */
  async activity(query: MapQuery) {
    const bbox = parseBBox(query);
    const precision = parsePrecision(query.precision);
    const since = new Date(
      Date.now() - MAP_ACTIVITY_WINDOW_HOURS * 60 * 60 * 1000,
    );
    const collection = await this.clusterViewport(
      bbox,
      { postedAfter: since },
      precision,
      false,
    );
    const empty =
      collection.features.length === 0
        ? getCopy('MAP_ACTIVITY_EMPTY')
        : undefined;

    return {
      ...collection,
      bbox,
      windowHours: MAP_ACTIVITY_WINDOW_HOURS,
      since: since.toISOString(),
      labels: {
        title: getCopy('MAP_ACTIVITY_TITLE'),
        empty: getCopy('MAP_ACTIVITY_EMPTY'),
        updated: getCopy('MAP_ACTIVITY_UPDATED'),
        window: getCopy('MAP_ACTIVITY_WINDOW'),
      },
      empty,
    };
  }

  async videos(query: MapQuery) {
    const filters = parseMapFilters(query);
    const { limit, offset } = page(query.limit, query.offset);
    const precision = parsePrecision(query.precision);

    let qb: SelectQueryBuilder<Post>;
    if (query.lat?.trim() && query.lng?.trim()) {
      const lat = parseCoord(query.lat, 'lat');
      const lng = parseCoord(query.lng, 'lng');
      const cell = cellKey(lat, lng, precision);
      const { minLat, maxLat, minLng, maxLng } = cellBounds(cell, precision);
      qb = this.baseGeoQb({ minLat, maxLat, minLng, maxLng });
    } else {
      const bbox = parseBBox(query);
      qb = this.baseGeoQb(bbox);
    }

    this.applyFilters(qb, filters);
    qb.orderBy('p.publishedAt', 'DESC');

    const total = await qb.clone().getCount();
    const rows = await qb.skip(offset).take(limit).getMany();
    const items = await this.presentMany(rows);

    return {
      items,
      total,
      limit,
      offset,
      filters: presentFilters(filters),
      empty: items.length === 0 ? getCopy('MAP_EMPTY') : undefined,
    };
  }

  private async clusterViewport(
    bbox: BBox,
    filters: MapFilters,
    precision: number,
    includeSamples: boolean,
  ) {
    const qb = this.baseGeoQb(bbox);
    this.applyFilters(qb, filters);
    // Cap raw rows well above hotspot limit so dense cells still cluster.
    qb.orderBy('p.publishedAt', 'DESC').take(MAP_HOTSPOT_LIMIT * 4);

    const rows = await qb.getMany();
    const buckets = clusterByCell(rows, precision);
    const limited = buckets.slice(0, MAP_HOTSPOT_LIMIT);
    const maxCount = Math.max(1, ...limited.map((b) => b.posts.length));

    const sampleById = new Map<
      string,
      Awaited<ReturnType<MapService['presentMany']>>[number]
    >();
    if (includeSamples) {
      const samples = await this.presentMany(
        limited.map((b) => b.posts[0]).filter(Boolean) as Post[],
      );
      for (const sample of samples) sampleById.set(sample.videoId, sample);
    }

    const features = limited.map((b) => {
      const count = b.posts.length;
      const heatIndex = Number((count / maxCount).toFixed(4));
      const sample = includeSamples
        ? (sampleById.get(b.posts[0].id) ?? null)
        : undefined;
      return {
        type: 'Feature' as const,
        geometry: {
          type: 'Point' as const,
          coordinates: [b.lng, b.lat] as [number, number],
        },
        properties: {
          hotspotId: b.key,
          latitude: b.lat,
          longitude: b.lng,
          videoCount: count,
          heatIndex,
          ...(includeSamples
            ? {
                videoIds: b.posts.map((p) => p.id),
                sample,
              }
            : {}),
        },
      };
    });

    return {
      type: 'FeatureCollection' as const,
      features,
      count: features.length,
      truncated: buckets.length > MAP_HOTSPOT_LIMIT,
      limit: MAP_HOTSPOT_LIMIT,
      precision,
    };
  }

  private baseGeoQb(bbox: BBox) {
    return this.posts
      .createQueryBuilder('p')
      .where('p.status = :status', { status: 'PUBLISHED' })
      .andWhere('p.latitude IS NOT NULL')
      .andWhere('p.longitude IS NOT NULL')
      .andWhere('p.latitude::numeric BETWEEN :minLat AND :maxLat', {
        minLat: bbox.minLat,
        maxLat: bbox.maxLat,
      })
      .andWhere('p.longitude::numeric BETWEEN :minLng AND :maxLng', {
        minLng: bbox.minLng,
        maxLng: bbox.maxLng,
      });
  }

  private applyFilters(qb: SelectQueryBuilder<Post>, filters: MapFilters) {
    if (filters.type) {
      qb.andWhere('LOWER(p.propertyType) = :type', { type: filters.type });
    }
    if (filters.purpose) {
      const adTypes = PURPOSE_AD_TYPES[filters.purpose];
      qb.andWhere("LOWER(COALESCE(p.adType, '')) IN (:...adTypes)", {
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
    if (filters.postedAfter) {
      qb.andWhere('COALESCE(p.publishedAt, p.createdAt) >= :postedAfter', {
        postedAfter: filters.postedAfter,
      });
    }
    if (filters.postedBefore) {
      qb.andWhere('COALESCE(p.publishedAt, p.createdAt) <= :postedBefore', {
        postedBefore: filters.postedBefore,
      });
    }
  }

  private async presentMany(rows: Post[]) {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const advertisers = [...new Set(rows.map((r) => r.advertiserId))];

    const [mediaRows, users] = await Promise.all([
      this.media.find({
        where: { postId: In(ids) },
        order: { sortOrder: 'ASC' },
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
    const usernameById = new Map(users.map((u) => [u.id, u.username]));

    return rows.map((p) => {
      const media = mediaByPost.get(p.id) ?? [];
      const thumbnailUrl = thumbnailUrlFor(p.coverMediaId, media);
      const lat = p.latitude == null ? null : Number(p.latitude);
      const lng = p.longitude == null ? null : Number(p.longitude);
      return {
        videoId: p.id,
        postId: p.id,
        title: p.description?.slice(0, 120) || p.propertyType || 'Property',
        description: p.description,
        thumbnailUrl,
        price: p.price == null ? null : Number(p.price),
        propertyType: p.propertyType,
        purpose: purposeFromAdType(p.adType),
        adType: p.adType,
        cityId: p.cityId,
        city: p.city,
        district: p.district,
        latitude: lat,
        longitude: lng,
        advertiserId: p.advertiserId,
        advertiserUsername: usernameById.get(p.advertiserId) ?? '',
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

function parseBBox(query: MapQuery): BBox {
  const minLat = parseBound(query.minLat, 'lat');
  const maxLat = parseBound(query.maxLat, 'lat');
  const minLng = parseBound(query.minLng, 'lng');
  const maxLng = parseBound(query.maxLng, 'lng');
  if (
    minLat === undefined ||
    maxLat === undefined ||
    minLng === undefined ||
    maxLng === undefined ||
    minLat > maxLat ||
    minLng > maxLng
  ) {
    throw new AppError(ErrorCode.MAP_BBOX_INVALID, HttpStatus.BAD_REQUEST);
  }
  return { minLat, maxLat, minLng, maxLng };
}

function parseBound(raw: string | undefined, kind: 'lat' | 'lng'): number | undefined {
  if (raw == null || !String(raw).trim()) return undefined;
  return parseCoord(raw, kind);
}

function parseCoord(raw: string, kind: 'lat' | 'lng'): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    throw new AppError(ErrorCode.MAP_COORD_INVALID, HttpStatus.BAD_REQUEST);
  }
  if (kind === 'lat' && (n < -90 || n > 90)) {
    throw new AppError(ErrorCode.MAP_COORD_INVALID, HttpStatus.BAD_REQUEST);
  }
  if (kind === 'lng' && (n < -180 || n > 180)) {
    throw new AppError(ErrorCode.MAP_COORD_INVALID, HttpStatus.BAD_REQUEST);
  }
  return n;
}

function parseMapFilters(query: MapQuery): MapFilters {
  const purpose = parsePurpose(query.purpose);
  const type = query.type?.trim().toLowerCase() || undefined;
  const minPrice = parsePriceBound(query.minPrice);
  const maxPrice = parsePriceBound(query.maxPrice);
  if (
    minPrice != null &&
    maxPrice != null &&
    minPrice > maxPrice
  ) {
    throw new AppError(ErrorCode.FILTER_PRICE_INVALID, HttpStatus.BAD_REQUEST);
  }
  const postedAfter = parseIsoDate(query.postedAfter, 'start');
  const postedBefore = parseIsoDate(query.postedBefore, 'end');
  if (
    postedAfter &&
    postedBefore &&
    postedAfter.getTime() > postedBefore.getTime()
  ) {
    throw new AppError(ErrorCode.MAP_DATE_INVALID, HttpStatus.BAD_REQUEST);
  }
  return { purpose, type, minPrice, maxPrice, postedAfter, postedBefore };
}

function parseIsoDate(
  raw: string | undefined,
  edge: 'start' | 'end',
): Date | undefined {
  if (raw == null || !String(raw).trim()) return undefined;
  const s = raw.trim();
  // Allow bare YYYY-MM-DD
  const normalized =
    /^\d{4}-\d{2}-\d{2}$/.test(s)
      ? edge === 'start'
        ? `${s}T00:00:00.000Z`
        : `${s}T23:59:59.999Z`
      : s;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) {
    throw new AppError(ErrorCode.MAP_DATE_INVALID, HttpStatus.BAD_REQUEST);
  }
  return d;
}

function parsePrecision(raw?: string): number {
  if (raw == null || !String(raw).trim()) return MAP_CLUSTER_PRECISION;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 2 || n > 6) {
    throw new AppError(ErrorCode.MAP_BBOX_INVALID, HttpStatus.BAD_REQUEST);
  }
  return n;
}

function clusterByCell(rows: Post[], precision: number): HotspotBucket[] {
  const map = new Map<string, HotspotBucket>();
  for (const p of rows) {
    if (p.latitude == null || p.longitude == null) continue;
    const lat = Number(p.latitude);
    const lng = Number(p.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const key = cellKey(lat, lng, precision);
    const existing = map.get(key);
    if (existing) {
      existing.posts.push(p);
    } else {
      const [cellLat, cellLng] = key.split(',').map(Number);
      map.set(key, { key, lat: cellLat, lng: cellLng, posts: [p] });
    }
  }
  return [...map.values()].sort((a, b) => b.posts.length - a.posts.length);
}

function cellKey(lat: number, lng: number, precision: number): string {
  return `${lat.toFixed(precision)},${lng.toFixed(precision)}`;
}

function cellBounds(key: string, precision: number) {
  const [lat, lng] = key.split(',').map(Number);
  const half = Math.pow(10, -precision) / 2;
  return {
    minLat: lat - half,
    maxLat: lat + half,
    minLng: lng - half,
    maxLng: lng + half,
  };
}

function presentFilters(filters: MapFilters) {
  return {
    purpose: filters.purpose ?? null,
    type: filters.type ?? null,
    minPrice: filters.minPrice ?? null,
    maxPrice: filters.maxPrice ?? null,
    postedAfter: filters.postedAfter?.toISOString() ?? null,
    postedBefore: filters.postedBefore?.toISOString() ?? null,
  };
}

function page(limit?: string, offset?: string) {
  const l = Math.min(
    Math.max(Number(limit) || MAP_VIDEO_PAGE_SIZE, 1),
    MAP_VIDEO_MAX_PAGE,
  );
  const o = Math.max(Number(offset) || 0, 0);
  return { limit: l, offset: o };
}
