import { describe, expect, it, vi, beforeEach, type Mock } from 'vitest';
import { ErrorCode } from '../common/errors.js';
import {
  MAP_ACTIVITY_WINDOW_HOURS,
  MAP_HOTSPOT_LIMIT,
} from './map.constants.js';
import { MapService } from './map.service.js';

describe('MapService', () => {
  const posts = {
    createQueryBuilder: vi.fn(),
  };
  const media = { find: vi.fn(async (): Promise<unknown[]> => []) };
  const users = { find: vi.fn(async (): Promise<unknown[]> => []) };

  let service: MapService;

  function mockQb(rows: unknown[]) {
    const qb: Record<string, unknown> = {};
    const chain = [
      'where',
      'andWhere',
      'orderBy',
      'addOrderBy',
      'take',
      'skip',
    ];
    for (const m of chain) {
      qb[m] = vi.fn(() => qb);
    }
    qb.getMany = vi.fn(async () => rows);
    qb.getCount = vi.fn(async () => rows.length);
    qb.clone = vi.fn(() => qb);
    return qb;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    service = new MapService(
      posts as never,
      media as never,
      users as never,
    );
  });

  it('filtersMeta includes map copy and hotspot limit', () => {
    const meta = service.filtersMeta();
    expect(meta.labels.browse.en).toMatch(/map/i);
    expect(meta.labels.empty.en).toMatch(/no listings/i);
    expect(meta.hotspotLimit).toBe(MAP_HOTSPOT_LIMIT);
    expect(meta.datePosted).toBe(true);
    expect(meta.activityWindowHours).toBe(MAP_ACTIVITY_WINDOW_HOURS);
    expect(meta.labels.activityEmpty.en).toMatch(/no new property activity/i);
  });

  it('rejects incomplete bbox', async () => {
    await expect(
      service.hotspots({ minLat: '24', maxLat: '25', minLng: '46' }),
    ).rejects.toMatchObject({
      response: { error: ErrorCode.MAP_BBOX_INVALID },
    });
  });

  it('rejects inverted bbox', async () => {
    await expect(
      service.hotspots({
        minLat: '25',
        maxLat: '24',
        minLng: '46',
        maxLng: '47',
      }),
    ).rejects.toMatchObject({
      response: { error: ErrorCode.MAP_BBOX_INVALID },
    });
  });

  it('rejects invalid coordinates', async () => {
    await expect(
      service.hotspots({
        minLat: '91',
        maxLat: '92',
        minLng: '46',
        maxLng: '47',
      }),
    ).rejects.toMatchObject({
      response: { error: ErrorCode.MAP_COORD_INVALID },
    });
  });

  it('rejects invalid postedAfter', async () => {
    await expect(
      service.hotspots({
        minLat: '24',
        maxLat: '25',
        minLng: '46',
        maxLng: '47',
        postedAfter: 'not-a-date',
      }),
    ).rejects.toMatchObject({
      response: { error: ErrorCode.MAP_DATE_INVALID },
    });
  });

  it('returns empty FeatureCollection with MAP_EMPTY copy', async () => {
    posts.createQueryBuilder.mockReturnValue(mockQb([]));
    const result = await service.hotspots({
      minLat: '24',
      maxLat: '25',
      minLng: '46',
      maxLng: '47',
    });
    expect(result.type).toBe('FeatureCollection');
    expect(result.features).toHaveLength(0);
    expect(result.empty?.en).toMatch(/no listings/i);
    expect(result.limit).toBe(MAP_HOTSPOT_LIMIT);
  });

  it('clusters duplicate coordinates into one hotspot with heatIndex', async () => {
    const now = new Date();
    const rows = [
      {
        id: 'a',
        advertiserId: 'u1',
        latitude: '24.7136000',
        longitude: '46.6753000',
        price: '1000',
        propertyType: 'apartment',
        adType: 'rent',
        description: 'A',
        publishedAt: now,
        createdAt: now,
        viewCount: 0,
        coverMediaId: null,
        cityId: null,
        city: null,
        district: null,
      },
      {
        id: 'b',
        advertiserId: 'u1',
        latitude: '24.7136001',
        longitude: '46.6753001',
        price: '2000',
        propertyType: 'apartment',
        adType: 'rent',
        description: 'B',
        publishedAt: now,
        createdAt: now,
        viewCount: 0,
        coverMediaId: null,
        cityId: null,
        city: null,
        district: null,
      },
      {
        id: 'c',
        advertiserId: 'u2',
        latitude: '24.8000000',
        longitude: '46.8000000',
        price: '3000',
        propertyType: 'villa',
        adType: 'sale',
        description: 'C',
        publishedAt: now,
        createdAt: now,
        viewCount: 0,
        coverMediaId: null,
        cityId: null,
        city: null,
        district: null,
      },
    ];
    posts.createQueryBuilder.mockReturnValue(mockQb(rows));
    users.find.mockResolvedValue([
      { id: 'u1', username: 'alice' },
      { id: 'u2', username: 'bob' },
    ]);

    const result = await service.hotspots({
      minLat: '24',
      maxLat: '25',
      minLng: '46',
      maxLng: '47',
    });

    expect(result.features).toHaveLength(2);
    const dense = result.features.find((f) => f.properties.videoCount === 2);
    const sparse = result.features.find((f) => f.properties.videoCount === 1);
    expect(dense).toBeTruthy();
    expect(sparse).toBeTruthy();
    expect(dense!.properties.heatIndex).toBe(1);
    expect(sparse!.properties.heatIndex).toBe(0.5);
    expect(dense!.geometry.coordinates).toEqual([
      Number((46.6753).toFixed(4)),
      Number((24.7136).toFixed(4)),
    ]);
    expect(dense!.properties.sample?.advertiserUsername).toBe('alice');
  });

  it('videos by lat/lng returns feed for cluster cell', async () => {
    const now = new Date();
    const rows = [
      {
        id: 'a',
        advertiserId: 'u1',
        latitude: '24.7136',
        longitude: '46.6753',
        price: '1000',
        propertyType: 'apartment',
        adType: 'rent',
        description: 'Near Riyadh',
        publishedAt: now,
        createdAt: now,
        viewCount: 3,
        coverMediaId: null,
        cityId: null,
        city: 'Riyadh',
        district: null,
      },
    ];
    posts.createQueryBuilder.mockReturnValue(mockQb(rows));
    users.find.mockResolvedValue([{ id: 'u1', username: 'alice' }]);

    const result = await service.videos({
      lat: '24.7136',
      lng: '46.6753',
    });
    expect(result.items).toHaveLength(1);
    expect(result.items[0].latitude).toBe(24.7136);
    expect(result.items[0].title).toMatch(/Riyadh|Near/);
    expect(result.empty).toBeUndefined();
  });

  it('videos empty state', async () => {
    posts.createQueryBuilder.mockReturnValue(mockQb([]));
    const result = await service.videos({
      minLat: '24',
      maxLat: '25',
      minLng: '46',
      maxLng: '47',
    });
    expect(result.items).toHaveLength(0);
    expect(result.empty?.ar).toMatch(/لا توجد/);
  });

  it('activity limits the heat map to the past 24 hours', async () => {
    const qb = mockQb([]);
    posts.createQueryBuilder.mockReturnValue(qb);
    const before = Date.now();

    const result = await service.activity({
      minLat: '24',
      maxLat: '25',
      minLng: '46',
      maxLng: '47',
    });

    expect(result.windowHours).toBe(24);
    expect(result.features).toHaveLength(0);
    expect(result.empty?.en).toBe('No new property activity');
    expect(result.labels.title.ar).toBe('النشاط العقاري الآن');
    expect(result.labels.window.en).toBe('Past 24 hours');

    const postedAfterCall = (qb.andWhere as Mock).mock.calls.find(
      (call) => String(call[0]).includes('postedAfter'),
    );
    expect(postedAfterCall).toBeTruthy();
    const since = (postedAfterCall![1] as { postedAfter: Date }).postedAfter;
    const ageMs = before - since.getTime();
    expect(ageMs).toBeGreaterThanOrEqual(24 * 60 * 60 * 1000 - 1000);
    expect(ageMs).toBeLessThanOrEqual(24 * 60 * 60 * 1000 + 2000);
  });

  it('activity clusters recent videos without browse samples', async () => {
    const now = new Date();
    const rows = [
      {
        id: 'a',
        advertiserId: 'u1',
        latitude: '24.7136000',
        longitude: '46.6753000',
        publishedAt: now,
        createdAt: now,
      },
      {
        id: 'b',
        advertiserId: 'u1',
        latitude: '24.7136001',
        longitude: '46.6753001',
        publishedAt: now,
        createdAt: now,
      },
    ];
    posts.createQueryBuilder.mockReturnValue(mockQb(rows));

    const result = await service.activity({
      minLat: '24',
      maxLat: '25',
      minLng: '46',
      maxLng: '47',
    });

    expect(result.features).toHaveLength(1);
    expect(result.features[0].properties.videoCount).toBe(2);
    expect(result.features[0].properties.heatIndex).toBe(1);
    expect(result.features[0].properties).not.toHaveProperty('sample');
    expect(result.empty).toBeUndefined();
    expect(users.find).not.toHaveBeenCalled();
  });
});
