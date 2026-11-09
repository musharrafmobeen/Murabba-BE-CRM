import { describe, expect, it } from 'vitest';
import { CitiesService } from './cities.service.js';
import type { City } from './city.entity.js';

describe('CitiesService.autocomplete', () => {
  it('matches English, Arabic, and aliases without duplicates', async () => {
    const riyadh: City = {
      id: '1',
      code: 'RIYADH',
      nameEn: 'Riyadh',
      nameAr: 'الرياض',
      aliases: ['Riy'],
      isActive: true,
    };
    const qb = {
      where: () => qb,
      andWhere: () => qb,
      orderBy: () => qb,
      take: () => qb,
      getMany: async () => [riyadh],
    };
    const cities = {
      createQueryBuilder: () => qb,
      findOne: async () => null,
      save: async () => riyadh,
      create: (v: City) => v,
      find: async () => [riyadh],
    };
    const service = new CitiesService(cities as never);
    const rows = await service.autocomplete('Riy');
    expect(rows).toEqual([
      { id: '1', code: 'RIYADH', nameEn: 'Riyadh', nameAr: 'الرياض' },
    ]);
  });
});
