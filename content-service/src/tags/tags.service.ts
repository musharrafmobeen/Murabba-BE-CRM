import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AppError, ErrorCode } from '../common/errors.js';
import { PostTag } from './post-tag.entity.js';
import { Tag } from './tag.entity.js';
import { TAG_MAX_LEN, TAG_MAX_PER_POST, TAG_MIN_LEN } from './tags.constants.js';

export type TagPublic = {
  id: string;
  slug: string;
  nameEn: string;
  nameAr: string;
  usageCount: number;
};

@Injectable()
export class TagsService {
  constructor(
    @InjectRepository(Tag)
    private readonly tags: Repository<Tag>,
    @InjectRepository(PostTag)
    private readonly postTags: Repository<PostTag>,
  ) {}

  normalizeSlug(raw: string): string {
    return raw
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^\p{L}\p{N}-]+/gu, '')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, TAG_MAX_LEN);
  }

  async suggest(q: string, limit = 20): Promise<TagPublic[]> {
    const term = q.trim();
    const take = Math.min(Math.max(limit, 1), 50);
    const qb = this.tags
      .createQueryBuilder('t')
      .orderBy('t.usageCount', 'DESC')
      .addOrderBy('t.nameEn', 'ASC')
      .take(take);

    if (term) {
      const pattern = `%${term}%`;
      qb.where(
        `(t.slug ILIKE :pattern OR t.nameEn ILIKE :pattern OR t.nameAr ILIKE :pattern)`,
        { pattern },
      );
    }

    const rows = await qb.getMany();
    return rows.map(presentTag);
  }

  async listForPost(postId: string): Promise<TagPublic[]> {
    const links = await this.postTags.find({
      where: { postId },
      relations: { tag: true },
    });
    return links
      .map((l) => l.tag)
      .filter(Boolean)
      .sort((a, b) => a.slug.localeCompare(b.slug))
      .map(presentTag);
  }

  async slugsForPost(postId: string): Promise<string[]> {
    const tags = await this.listForPost(postId);
    return tags.map((t) => t.slug);
  }

  /** Replace all tags on a post. Returns normalized public tags. */
  async setPostTags(postId: string, rawTags: string[]): Promise<TagPublic[]> {
    if (rawTags.length > TAG_MAX_PER_POST) {
      throw new AppError(ErrorCode.TAG_TOO_MANY, HttpStatus.BAD_REQUEST);
    }

    const normalized: { slug: string; label: string }[] = [];
    const seen = new Set<string>();
    for (const raw of rawTags) {
      const label = String(raw ?? '').trim();
      if (!label) continue;
      const slug = this.normalizeSlug(label);
      if (slug.length < TAG_MIN_LEN || slug.length > TAG_MAX_LEN) {
        throw new AppError(ErrorCode.TAG_INVALID, HttpStatus.BAD_REQUEST, {
          tag: label,
        });
      }
      if (seen.has(slug)) continue;
      seen.add(slug);
      normalized.push({ slug, label });
    }

    const existing = await this.postTags.find({ where: { postId } });
    if (existing.length) {
      await this.postTags.delete({ postId });
      const oldIds = existing.map((e) => e.tagId);
      if (oldIds.length) {
        await this.tags
          .createQueryBuilder()
          .update(Tag)
          .set({ usageCount: () => `GREATEST("usageCount" - 1, 0)` })
          .where({ id: In(oldIds) })
          .execute();
      }
    }

    if (!normalized.length) return [];

    const resolved: Tag[] = [];
    for (const item of normalized) {
      let tag = await this.tags.findOne({ where: { slug: item.slug } });
      if (!tag) {
        tag = await this.tags.save(
          this.tags.create({
            slug: item.slug,
            nameEn: item.label,
            nameAr: item.label,
            usageCount: 0,
          }),
        );
      }
      resolved.push(tag);
    }

    await this.postTags.save(
      resolved.map((tag) => this.postTags.create({ postId, tagId: tag.id })),
    );
    await this.tags
      .createQueryBuilder()
      .update(Tag)
      .set({ usageCount: () => `"usageCount" + 1` })
      .where({ id: In(resolved.map((t) => t.id)) })
      .execute();

    return this.listForPost(postId);
  }

  async findPostIdsByTags(
    slugs: string[],
    mode: 'ANY' | 'ALL',
  ): Promise<string[]> {
    const clean = [
      ...new Set(slugs.map((s) => this.normalizeSlug(s)).filter(Boolean)),
    ];
    if (!clean.length) return [];

    const tags = await this.tags.find({ where: { slug: In(clean) } });
    if (!tags.length) return [];
    if (mode === 'ALL' && tags.length < clean.length) return [];

    const tagIds = tags.map((t) => t.id);
    if (mode === 'ANY') {
      const links = await this.postTags.find({
        where: { tagId: In(tagIds) },
      });
      return [...new Set(links.map((l) => l.postId))];
    }

    // ALL: post must have every selected tag
    const links = await this.postTags
      .createQueryBuilder('pt')
      .select('pt.postId', 'postId')
      .addSelect('COUNT(DISTINCT pt.tagId)', 'cnt')
      .where('pt.tagId IN (:...tagIds)', { tagIds })
      .groupBy('pt.postId')
      .having('COUNT(DISTINCT pt.tagId) = :need', { need: tagIds.length })
      .getRawMany<{ postId: string; cnt: string }>();

    return links.map((r) => r.postId);
  }
}

function presentTag(t: Tag): TagPublic {
  return {
    id: t.id,
    slug: t.slug,
    nameEn: t.nameEn,
    nameAr: t.nameAr,
    usageCount: t.usageCount,
  };
}
