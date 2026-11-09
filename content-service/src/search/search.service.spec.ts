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
          price: 900000,
          thumbnailUrl: '/uploads/x.jpg',
          advertiserId: 'a1',
          advertiserUsername: 'adv1',
          status: 'PUBLISHED' as const,
          publishedAt: new Date().toISOString(),
        },
      ],
      total: 1,
    })),
    getByIds: vi.fn(async () => []),
  };

  const users = {
    findAndCount: vi.fn(async () => [[], 0]),
  };

  const service = new SearchService(
    cities as never,
    elastic as never,
    postgresIndex as never,
    store as never,
    users as never,
  );

  it('unified search returns city videos by property cityId', async () => {
    const result = await service.unified('Riyadh');
    expect(store.listByCity).toHaveBeenCalledWith('c1', {
      propertyType: undefined,
      limit: 20,
      offset: 0,
    });
    expect(result.cities[0].nameEn).toBe('Riyadh');
    expect(result.videos[0].city).toBe('Riyadh');
    expect(result.totalVideos).toBe(1);
  });

  it('videosByCity requires cityId', async () => {
    await expect(service.videosByCity('')).rejects.toMatchObject({
      response: { error: ErrorCode.CITY_NOT_FOUND },
    });
  });

  it('videosByCity supports type filter', async () => {
    await service.videosByCity('c1', 'villa', '10', '0');
    expect(store.listByCity).toHaveBeenCalledWith('c1', {
      propertyType: 'villa',
      limit: 10,
      offset: 0,
    });
  });
});
