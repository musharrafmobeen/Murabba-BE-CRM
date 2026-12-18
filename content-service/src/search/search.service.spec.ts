import { describe, expect, it, vi } from 'vitest';
import { AppError, ErrorCode } from '../common/errors.js';
import { SearchService } from './search.service.js';

describe('SearchService', () => {
  const cities = {
    autocomplete: vi.fn(async () => [
      { id: 'c1', code: 'RIYADH', nameEn: 'Riyadh', nameAr: 'الرياض' },
    ]),
    resolveSearchCities: vi.fn(async () => [
      {
        id: 'c1',
        code: 'RIYADH',
        nameEn: 'Riyadh',
        nameAr: 'الرياض',
        aliases: [],
        isActive: true,
      },
    ]),
    requireById: vi.fn(async (id: string) => {
      if (id !== 'c1') throw new AppError(ErrorCode.CITY_NOT_FOUND, 400 as never);
      return { id: 'c1', nameEn: 'Riyadh', nameAr: 'الرياض' };
    }),
  };

  const elastic = {
    enabled: () => false,
    searchIds: vi.fn(),
  };

  const postgresIndex = {
    search: vi.fn(async () => ({ items: [], total: 0 })),
  };

  const store = {
    listByCity: vi.fn(async () => ({
      items: [
        {
          videoId: 'v1',
          postId: 'v1',
          cityId: 'c1',
          cityNameEn: 'Riyadh',
          cityNameAr: 'الرياض',
          district: 'Al-Worood',
          propertyType: 'villa',
          title: 'Nice villa',
          description: 'Nice villa',
          price: 900000,
          thumbnailUrl: '/uploads/x.jpg',
          advertiserId: 'a1',
          advertiserUsername: 'adv1',
          status: 'PUBLISHED' as const,
          publishedAt: new Date().toISOString(),
          media: [],
        },
      ],
      total: 1,
    })),
    listByAdvertiser: vi.fn(async () => ({ items: [], total: 0 })),
    listByPropertyType: vi.fn(async () => ({ items: [], total: 0 })),
    getByIds: vi.fn(async (): Promise<unknown[]> => []),
  };

  const users = {
    findAndCount: vi.fn(async () => [[], 0]),
    find: vi.fn(async () => [
      { id: 'a1', username: 'adv1', isAdvertiser: true, status: 'ACTIVE' },
    ]),
  };

  const tags = {
    suggest: vi.fn(async (): Promise<unknown[]> => []),
    normalizeSlug: (s: string) =>
      s
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '-'),
  };

  const service = new SearchService(
    cities as never,
    tags as never,
    elastic as never,
    postgresIndex as never,
    store as never,
    users as never,
  );

  it('unified exact city goes to Scylla/store by cityId (skips OpenSearch)', async () => {
    const result = await service.unified('Riyadh');
    expect(store.listByCity).toHaveBeenCalledWith('c1', {
      limit: 20,
      offset: 0,
    });
    expect(elastic.searchIds).not.toHaveBeenCalled();
    expect(result.cities[0].nameEn).toBe('Riyadh');
    expect(result.videos[0].city).toBe('Riyadh');
    expect(result.totalVideos).toBe(1);
  });

  it('unified free text uses OpenSearch/Postgres text path', async () => {
    store.listByCity.mockClear();
    postgresIndex.search.mockClear();
    cities.resolveSearchCities.mockResolvedValue([]);
    await service.unified('villa near park');
    expect(postgresIndex.search).toHaveBeenCalled();
    expect(store.listByCity).not.toHaveBeenCalled();
    // restore exact-city behaviour for later tests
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
  });

  it('videosByCity requires cityId', async () => {
    await expect(service.videosByCity('')).rejects.toMatchObject({
      response: { error: ErrorCode.CITY_NOT_FOUND },
    });
  });

  it('videosByCity supports type filter via store', async () => {
    await service.videosByCity('c1', 'villa', '10', '0');
    expect(store.listByCity).toHaveBeenCalledWith('c1', {
      propertyType: 'villa',
      limit: 10,
      offset: 0,
    });
  });
});
