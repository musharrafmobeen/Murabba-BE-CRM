import { HttpStatus, Injectable, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AppError, ErrorCode } from '../common/errors.js';
import { CITY_SEED } from './cities.seed.js';
import { City } from './city.entity.js';

@Injectable()
export class CitiesService implements OnModuleInit {
  constructor(
    @InjectRepository(City)
    private readonly cities: Repository<City>,
  ) {}

  async onModuleInit() {
    for (const row of CITY_SEED) {
      const existing = await this.cities.findOne({ where: { code: row.code } });
      if (existing) continue;
      await this.cities.save(this.cities.create(row));
    }
  }

  async findByIds(ids: string[]): Promise<City[]> {
    if (!ids.length) return [];
    return this.cities.find({ where: { id: In(ids) } });
  }

  async requireById(id: string): Promise<City> {
    const city = await this.cities.findOne({
      where: { id, isActive: true },
    });
    if (!city) {
      throw new AppError(ErrorCode.CITY_NOT_FOUND, HttpStatus.BAD_REQUEST);
    }
    return city;
  }

  async autocomplete(q: string, limit = 10) {
    const term = q.trim();
    if (!term) return [];

    const pattern = `%${term}%`;
    const rows = await this.cities
      .createQueryBuilder('c')
      .where('c.isActive = true')
      .andWhere(
        `(c.nameEn ILIKE :pattern OR c.nameAr ILIKE :pattern OR EXISTS (
          SELECT 1 FROM unnest(c.aliases) AS a WHERE a ILIKE :pattern
        ))`,
        { pattern },
      )
      .orderBy('c.nameEn', 'ASC')
      .take(Math.min(Math.max(limit, 1), 20))
      .getMany();

    return rows.map((c) => this.toPublic(c));
  }

  async findMatching(q: string): Promise<City[]> {
    const term = q.trim();
    if (!term) return [];
    const pattern = `%${term}%`;
    return this.cities
      .createQueryBuilder('c')
      .where('c.isActive = true')
      .andWhere(
        `(c.nameEn ILIKE :pattern OR c.nameAr ILIKE :pattern OR EXISTS (
          SELECT 1 FROM unnest(c.aliases) AS a WHERE a ILIKE :pattern
        ))`,
        { pattern },
      )
      .getMany();
  }

  /** Exact / strong match for unified search video filter. */
  async resolveSearchCities(q: string): Promise<City[]> {
    const term = q.trim();
    if (!term) return [];
    const lower = term.toLowerCase();
    const all = await this.cities.find({ where: { isActive: true } });
    return all.filter((c) => {
      if (c.nameEn.toLowerCase() === lower || c.nameAr === term) return true;
      if (c.aliases.some((a) => a.toLowerCase() === lower || a === term)) {
        return true;
      }
      if (
        c.nameEn.toLowerCase().startsWith(lower) ||
        c.nameAr.startsWith(term)
      ) {
        return true;
      }
      return c.aliases.some(
        (a) => a.toLowerCase().startsWith(lower) || a.startsWith(term),
      );
    });
  }

  toPublic(city: City) {
    return {
      id: city.id,
      code: city.code,
      nameEn: city.nameEn,
      nameAr: city.nameAr,
    };
  }
}
