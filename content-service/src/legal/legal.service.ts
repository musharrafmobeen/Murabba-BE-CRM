import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { found, rethrowConflict } from '../common/cms.js';
import { LegalPage } from './legal-page.entity.js';
import type { CreateLegalDto, UpdateLegalDto } from './legal.dto.js';
import type { LegalContent, LegalKind } from './legal.types.js';

@Injectable()
export class LegalService {
  constructor(
    @InjectRepository(LegalPage)
    private readonly pages: Repository<LegalPage>,
  ) {}

  getTerms() {
    return this.getByKind('TERMS');
  }

  getPrivacy() {
    return this.getByKind('PRIVACY');
  }

  async getByKind(kind: LegalKind): Promise<LegalContent> {
    const row = found(
      await this.pages.findOne({
        where: { kind, isActive: true },
        order: { updatedAt: 'DESC' },
      }),
    );
    return this.toPublic(row);
  }

  list() {
    return this.pages.find({ order: { kind: 'ASC', updatedAt: 'DESC' } });
  }

  async getById(id: string) {
    return found(await this.pages.findOneBy({ id }));
  }

  async create(dto: CreateLegalDto) {
    const row = this.pages.create({
      kind: dto.kind,
      en: dto.en,
      ar: dto.ar,
      isActive: dto.isActive ?? true,
    });
    return this.saveExclusiveForKind(row);
  }

  async update(id: string, dto: UpdateLegalDto) {
    const row = await this.getById(id);
    if (dto.en) row.en = dto.en;
    if (dto.ar) row.ar = dto.ar;
    if (dto.isActive !== undefined) row.isActive = dto.isActive;
    return this.saveExclusiveForKind(row);
  }

  async remove(id: string) {
    const row = await this.getById(id);
    try {
      await this.pages.remove(row);
    } catch (error) {
      rethrowConflict(error);
    }
    return { id };
  }

  /** Only one active page per kind (mirrors About exclusive-active). */
  private async saveExclusiveForKind(row: LegalPage) {
    if (row.isActive) {
      await this.pages
        .createQueryBuilder()
        .update()
        .set({ isActive: false })
        .where('kind = :kind', { kind: row.kind })
        .execute();
      row.isActive = true;
    }
    try {
      return await this.pages.save(row);
    } catch (error) {
      rethrowConflict(error);
    }
  }

  private toPublic(row: LegalPage): LegalContent {
    return {
      kind: row.kind,
      en: row.en,
      ar: row.ar,
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
