import { describe, expect, it, vi, beforeEach } from 'vitest';
import { ErrorCode } from '../common/errors.js';
import { SearchService } from './search.service.js';
import type { VideoDocument } from './video-document.js';

const sampleDoc = (overrides: Partial<VideoDocument> = {}): VideoDocument => ({
  videoId: 'p1',
  postId: 'p1',
  cityId: 'c1',
  cityNameEn: 'Riyadh',
  cityNameAr: 'الرياض',
  district: 'Al-Worood',
  propertyType: 'villa',
  title: 'Nice villa',
  description: 'Full description for detail page',
  price: 900000,
  thumbnailUrl: '/uploads/cover.jpg',
  advertiserId: 'a1',
  advertiserUsername: 'adv1',
  status: 'PUBLISHED',
  publishedAt: '2026-01-01T00:00:00.000Z',
  media: [
    {
      id: 'm1',
      kind: 'IMAGE',
      url: '/uploads/cover.jpg',
      sortOrder: 0,
    },
    {
      id: 'm2',
      kind: 'VIDEO',
      url: '/uploads/clip.mp4',
      sortOrder: 1,
    },
  ],
  ...overrides,
});

describe('SearchService routing (Scylla → OpenSearch → Postgres)', () => {
  const cities = {
    autocomplete: vi.fn(async (): Promise<unknown[]> => []),
    resolveSearchCities: vi.fn(async (): Promise<unknown[]> => []),
    requireById: vi.fn(async (id: string) => ({
      id,
      nameEn: 'Riyadh',
      nameAr: 'الرياض',
    })),
  };

  const elastic = {
    enabled: vi.fn(() => true),
    searchIds: vi.fn(async () => ({ ids: ['p1'], total: 1 })),
  };

  const postgresIndex = {
    search: vi.fn(async () => ({
      items: [sampleDoc({ videoId: 'pg1', postId: 'pg1' })],
      total: 1,
    })),
  };

  const store = {
    listByCity: vi.fn(async () => ({ items: [sampleDoc()], total: 1 })),
    listByAdvertiser: vi.fn(async () => ({
      items: [sampleDoc({ advertiserId: 'a9' })],
      total: 1,
    })),
    listByPropertyType: vi.fn(async () => ({
      items: [sampleDoc({ propertyType: 'apartment' })],
      total: 1,
    })),
    getByIds: vi.fn(async (ids: string[]) =>
      ids.map((id) => sampleDoc({ videoId: id, postId: id })),
    ),
  };

  const users = {
    findAndCount: vi.fn(async () => [[], 0]),
    find: vi.fn(async () => [
      {
        id: 'a1',
        username: 'adv1',
        isAdvertiser: true,
        status: 'ACTIVE',
      },
    ]),
  };

  const tags = {
    suggest: vi.fn(async () => [
      {
        id: 't1',
        slug: 'villa',
        nameEn: 'Villa',
        nameAr: 'فيلا',
        usageCount: 1,
      },
    ]),
    normalizeSlug: (s: string) =>
      s
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '-'),
  };

  let service: SearchService;

  beforeEach(() => {
    vi.clearAllMocks();
    elastic.enabled.mockReturnValue(true);
    cities.resolveSearchCities.mockResolvedValue([]);
    cities.autocomplete.mockResolvedValue([]);
    service = new SearchService(
      cities as never,
      tags as never,
      elastic as never,
      postgresIndex as never,
      store as never,
      users as never,
    );
  });

  it('cityId feed uses store only (no OpenSearch)', async () => {
    await service.videosByCity('c1', 'villa', '10', '0');
    expect(store.listByCity).toHaveBeenCalledWith('c1', {
      propertyType: 'villa',
      limit: 10,
      offset: 0,
    });
    expect(elastic.searchIds).not.toHaveBeenCalled();
    expect(postgresIndex.search).not.toHaveBeenCalled();
  });

  it('advertiserId feed uses store only (no OpenSearch)', async () => {
    await service.videosByAdvertiser('a1', undefined, '5', '0');
    expect(store.listByAdvertiser).toHaveBeenCalledWith('a1', {
      propertyType: undefined,
      limit: 5,
      offset: 0,
    });
    expect(elastic.searchIds).not.toHaveBeenCalled();
  });

  it('property-type feed uses store only (no OpenSearch)', async () => {
    await service.videosByPropertyType('villa', '20', '0');
    expect(store.listByPropertyType).toHaveBeenCalledWith('villa', {
      limit: 20,
      offset: 0,
    });
    expect(elastic.searchIds).not.toHaveBeenCalled();
  });

  it('post-by-id uses store.getByIds and returns full post media/description', async () => {
    const detail = await service.videoById('p1');
    expect(store.getByIds).toHaveBeenCalledWith(['p1']);
    expect(elastic.searchIds).not.toHaveBeenCalled();
    expect(detail.description).toBe('Full description for detail page');
    expect(detail.media).toHaveLength(2);
    expect(detail.media[1].kind).toBe('VIDEO');
    expect(detail.title).toBe('Nice villa');
    expect(detail.price).toBe(900000);
  });

  it('exact city unified search uses store.listByCity (no OpenSearch)', async () => {
    cities.resolveSearchCities.mockResolvedValue([
      {
        id: 'c1',
        code: 'RIYADH',
        nameEn: 'Riyadh',
        nameAr: 'الرياض',
        aliases: [],
        isActive: true,
      },
    ]);
    await service.unified('Riyadh');
    expect(store.listByCity).toHaveBeenCalledWith('c1', {
      limit: 20,
      offset: 0,
    });
    expect(elastic.searchIds).not.toHaveBeenCalled();
  });

  it('free-text unified search uses OpenSearch then hydrates via store', async () => {
    cities.resolveSearchCities.mockResolvedValue([]);
    await service.unified('cheap villa with garden');
    expect(elastic.searchIds).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'cheap villa with garden' }),
    );
    expect(store.getByIds).toHaveBeenCalledWith(['p1']);
    expect(store.listByCity).not.toHaveBeenCalled();
    expect(postgresIndex.search).not.toHaveBeenCalled();
  });

  it('free-text falls back to Postgres index when OpenSearch disabled', async () => {
    elastic.enabled.mockReturnValue(false);
    cities.resolveSearchCities.mockResolvedValue([]);
    await service.unified('something random');
    expect(elastic.searchIds).not.toHaveBeenCalled();
    expect(postgresIndex.search).toHaveBeenCalled();
  });

  it('free-text falls back to Postgres index when OpenSearch throws', async () => {
    elastic.searchIds.mockRejectedValueOnce(new Error('os down'));
    cities.resolveSearchCities.mockResolvedValue([]);
    await service.unified('something random');
    expect(postgresIndex.search).toHaveBeenCalled();
  });

  it('videoById 404 when store returns empty', async () => {
    store.getByIds.mockResolvedValueOnce([]);
    await expect(service.videoById('missing')).rejects.toMatchObject({
      response: { error: ErrorCode.POST_NOT_FOUND },
    });
  });

  it('tag filter uses OpenSearch then hydrates; returns chips + tagMode', async () => {
    elastic.searchIds.mockResolvedValueOnce({ ids: ['p1'], total: 1 });
    const result = await service.videosFiltered({
      tags: ['villa', 'garden'],
      tagMode: 'ANY',
      sort: 'newest',
      limit: '10',
      offset: '0',
    });
    expect(elastic.searchIds).toHaveBeenCalledWith(
      expect.objectContaining({
        tags: ['villa', 'garden'],
        tagMode: 'ANY',
        sort: 'newest',
      }),
    );
    expect(store.getByIds).toHaveBeenCalledWith(['p1']);
    expect(result.tagMode).toBe('ANY');
    expect(result.sort).toBe('newest');
    expect(result.tags.length).toBe(2);
    expect(result.items[0]?.advertiserIsAdvertiser).toBe(true);
    expect(result.items[0]?.canFollow).toBe(true);
  });

  it('cityId alone is allowed and q is passed to search', async () => {
    elastic.enabled.mockReturnValue(false);
    await service.videosFiltered({ cityId: 'c1', q: 'garden' });
    expect(postgresIndex.search).toHaveBeenCalledWith(
      expect.objectContaining({ cityId: 'c1', q: 'garden' }),
    );
  });

  it('tag ALL mode + liked sort passed to index', async () => {
    elastic.enabled.mockReturnValue(false);
    await service.videosFiltered({
      tags: ['villa', 'pool'],
      tagMode: 'ALL',
      sort: 'liked',
    });
    expect(postgresIndex.search).toHaveBeenCalledWith(
      expect.objectContaining({
        tags: ['villa', 'pool'],
        tagMode: 'ALL',
        sort: 'liked',
      }),
    );
  });
});
