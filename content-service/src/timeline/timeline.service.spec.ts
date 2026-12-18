import { describe, expect, it, vi, beforeEach } from 'vitest';
import { ErrorCode } from '../common/errors.js';
import { TimelineService } from './timeline.service.js';

describe('TimelineService', () => {
  const posts = {
    createQueryBuilder: vi.fn(),
  };
  const media = { find: vi.fn(async (): Promise<unknown[]> => []) };
  const follows = {
    find: vi.fn(async (): Promise<unknown[]> => []),
    delete: vi.fn(async () => undefined),
  };
  const likes = { find: vi.fn(async (): Promise<unknown[]> => []) };
  const comments = { find: vi.fn(async (): Promise<unknown[]> => []) };
  const users = { find: vi.fn(async (): Promise<unknown[]> => []) };
  const viewerContext = {
    findOne: vi.fn(async () => null),
    save: vi.fn(async (row: unknown) => row),
    create: vi.fn((row: unknown) => row),
  };
  const cities = {
    requireById: vi.fn(async (id: string) => ({ id })),
    findByIds: vi.fn(async () => [
      { id: 'c1', nameEn: 'Riyadh', nameAr: 'الرياض' },
    ]),
  };

  let service: TimelineService;

  function mockQb(rows: unknown[]) {
    const qb: Record<string, unknown> = {};
    const chain = [
      'where',
      'andWhere',
      'orderBy',
      'addOrderBy',
      'addSelect',
      'setParameters',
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
    service = new TimelineService(
      posts as never,
      media as never,
      follows as never,
      likes as never,
      comments as never,
      users as never,
      viewerContext as never,
      cities as never,
    );
  });

  it('rejects invalid tab', async () => {
    await expect(service.feed(undefined, { tab: 'friends' })).rejects.toMatchObject({
      response: { error: ErrorCode.TIMELINE_TAB_INVALID },
    });
  });

  it('following requires login', async () => {
    await expect(
      service.feed(undefined, { tab: 'following' }),
    ).rejects.toMatchObject({
      response: { error: ErrorCode.TIMELINE_LOGIN_REQUIRED },
    });
  });

  it('following empty when user follows nobody', async () => {
    follows.find.mockResolvedValue([]);
    const result = await service.feed({ id: 'u1' } as never, {
      tab: 'following',
    });
    expect(result.tab).toBe('following');
    expect(result.items).toHaveLength(0);
    expect(result.empty?.en).toMatch(/not following/i);
    expect(result.preloadAt).toBe(7);
    expect(result.pageSizeHint).toBe(10);
  });

  it('requires purpose when optional filters present', async () => {
    await expect(
      service.feed(undefined, { tab: 'public', type: 'villa' }),
    ).rejects.toMatchObject({
      response: { error: ErrorCode.FILTER_PURPOSE_REQUIRED },
    });
  });

  it('filtersMeta returns Rent/Buy', () => {
    const meta = service.filtersMeta();
    expect(meta.purposes.map((p) => p.value)).toEqual(['RENT', 'BUY']);
    expect(meta.propertyTypes.length).toBeGreaterThanOrEqual(4);
  });

  it('rejects invalid purpose', async () => {
    await expect(
      service.feed(undefined, { tab: 'public', purpose: 'lease' }),
    ).rejects.toMatchObject({
      response: { error: ErrorCode.FILTER_PURPOSE_INVALID },
    });
  });

  it('rejects minPrice greater than maxPrice', async () => {
    await expect(
      service.feed(undefined, {
        tab: 'public',
        purpose: 'RENT',
        minPrice: '5000',
        maxPrice: '1000',
      }),
    ).rejects.toMatchObject({
      response: { error: ErrorCode.FILTER_PRICE_INVALID },
    });
  });

  it('applies purpose filter and echoes chips', async () => {
    const row = {
      id: 'p-rent',
      advertiserId: 'a1',
      status: 'PUBLISHED',
      cityId: 'c1',
      city: 'Riyadh',
      district: null,
      description: 'Apartment for rent',
      propertyType: 'apartment',
      adType: 'rent',
      price: '2000',
      coverMediaId: null,
      publishedAt: new Date('2026-01-01'),
      createdAt: new Date('2026-01-01'),
      viewCount: 0,
    };
    const qb = mockQb([row]);
    posts.createQueryBuilder.mockReturnValue(qb);
    users.find.mockResolvedValue([
      { id: 'a1', username: 'adv', isAdvertiser: true, status: 'ACTIVE' },
    ]);

    const result = await service.feed(undefined, {
      tab: 'public',
      purpose: 'RENT',
      type: 'apartment',
      minPrice: '1000',
      maxPrice: '3000',
    });

    expect(result.filters).toMatchObject({
      purpose: 'RENT',
      type: 'apartment',
      minPrice: 1000,
      maxPrice: 3000,
    });
    expect(result.items[0]?.purpose).toBe('RENT');
    expect(result.items[0]?.cityAr).toBe('الرياض');
    expect(result.items[0]?.advertiserIsAdvertiser).toBe(true);
    expect(result.items[0]?.canFollow).toBe(true);
    expect(qb.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('adType'),
      expect.objectContaining({ adTypes: expect.arrayContaining(['rent']) }),
    );
  });

  it('public feed returns page metadata', async () => {
    const row = {
      id: 'p1',
      advertiserId: 'a1',
      status: 'PUBLISHED',
      cityId: 'c1',
      city: 'Riyadh',
      district: null,
      description: 'Villa',
      propertyType: 'villa',
      price: '100',
      coverMediaId: null,
      publishedAt: new Date('2026-01-01'),
      createdAt: new Date('2026-01-01'),
      viewCount: 0,
    };
    posts.createQueryBuilder.mockReturnValue(mockQb([row]));
    users.find.mockResolvedValue([
      { id: 'a1', username: 'adv', isAdvertiser: true, status: 'ACTIVE' },
    ]);

    const result = await service.feed(undefined, {
      tab: 'public',
      limit: '10',
      offset: '0',
    });
    expect(result.tab).toBe('public');
    expect(result.items.length).toBeGreaterThanOrEqual(1);
    expect(result.hasMore).toBe(false);
    expect(result.nextOffset).toBe(result.items.length);
    expect(result.preloadAt).toBe(7);
    expect(result.items[0]?.cityAr).toBe('الرياض');
  });

  it('allows cityId without purpose', async () => {
    posts.createQueryBuilder.mockReturnValue(mockQb([]));
    const result = await service.feed(undefined, {
      tab: 'public',
      cityId: 'c1',
    });
    expect(cities.requireById).toHaveBeenCalledWith('c1');
    expect(result.filters?.cityId).toBe('c1');
  });

  it('following drops follows whose target is no longer an advertiser', async () => {
    follows.find.mockResolvedValue([
      { followingId: 'adv1' },
      { followingId: 'gone' },
    ]);
    users.find
      .mockResolvedValueOnce([
        { id: 'adv1', isAdvertiser: true, status: 'ACTIVE' },
        { id: 'gone', isAdvertiser: false, status: 'ACTIVE' },
      ])
      .mockResolvedValueOnce([
        { id: 'adv1', username: 'adv', isAdvertiser: true, status: 'ACTIVE' },
      ]);
    const qb = mockQb([]);
    posts.createQueryBuilder.mockReturnValue(qb);

    await service.feed({ id: 'u1' } as never, { tab: 'following' });
    expect(follows.delete).toHaveBeenCalled();
    expect(qb.andWhere).toHaveBeenCalledWith(
      'p.advertiserId IN (:...advertiserIds)',
      { advertiserIds: ['adv1'] },
    );
  });

  it('ranks public feed by lat/lng when search input is absent', async () => {
    const qb = mockQb([]);
    posts.createQueryBuilder.mockReturnValue(qb);
    await service.feed(undefined, {
      tab: 'public',
      lat: '24.7',
      lng: '46.7',
      deviceId: 'guest-device-1',
    });
    expect(viewerContext.save).toHaveBeenCalled();
    expect(qb.addSelect).toHaveBeenCalled();
    expect(qb.orderBy).toHaveBeenCalledWith('no_geo', 'ASC');
  });
});
