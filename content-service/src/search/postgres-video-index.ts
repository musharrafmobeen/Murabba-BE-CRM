import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthUser } from '../auth/auth-user.entity.js';
import { City } from '../cities/city.entity.js';
import { PostMedia } from '../posts/post-media.entity.js';
import { Post } from '../posts/post.entity.js';
import type { VideoDocument } from './video-document.js';
import type { VideoIndex, VideoSearchQuery } from './video-index.js';

/** Fallback when Elasticsearch is not configured. Uses property cityId only. */
@Injectable()
export class PostgresVideoIndex implements VideoIndex {
  constructor(
    @InjectRepository(Post)
    private readonly posts: Repository<Post>,
    @InjectRepository(PostMedia)
    private readonly media: Repository<PostMedia>,
    @InjectRepository(City)
    private readonly cities: Repository<City>,
    @InjectRepository(AuthUser)
    private readonly users: Repository<AuthUser>,
  ) {}

  async upsert(_doc: VideoDocument): Promise<void> {
    // Canonical rows live in Postgres posts; nothing extra to write.
  }

  async remove(_videoId: string): Promise<void> {
    // Soft-delete / status change is owned by posts service.
  }

  async search(
    query: VideoSearchQuery,
  ): Promise<{ items: VideoDocument[]; total: number }> {
    const qb = this.posts
      .createQueryBuilder('p')
      .where('p.status = :status', { status: 'PUBLISHED' })
      .andWhere('p.cityId IS NOT NULL');

    if (query.cityId) {
      qb.andWhere('p.cityId = :cityId', { cityId: query.cityId });
    }
    if (query.propertyType) {
      qb.andWhere('LOWER(p.propertyType) = LOWER(:type)', {
        type: query.propertyType,
      });
    }
    if (query.q?.trim()) {
      const pattern = `%${query.q.trim()}%`;
      qb.andWhere(
        `(p.description ILIKE :pattern OR p.propertyType ILIKE :pattern OR p.district ILIKE :pattern OR p.city ILIKE :pattern)`,
        { pattern },
      );
    }

    const total = await qb.clone().getCount();
    const rows = await qb
      .orderBy('p.publishedAt', 'DESC')
      .skip(query.offset)
      .take(query.limit)
      .getMany();

    const items = await Promise.all(rows.map((p) => this.toDoc(p)));
    return { items, total };
  }

  private async toDoc(post: Post): Promise<VideoDocument> {
    const city = post.cityId
      ? await this.cities.findOne({ where: { id: post.cityId } })
      : null;
    const advertiser = await this.users.findOne({
      where: { id: post.advertiserId },
    });
    let thumbnailUrl: string | null = null;
    if (post.coverMediaId) {
      const cover = await this.media.findOne({
        where: { id: post.coverMediaId },
      });
      if (cover) thumbnailUrl = `/uploads/${cover.path}`;
    }
    if (!thumbnailUrl) {
      const first = await this.media.findOne({
        where: { postId: post.id },
        order: { sortOrder: 'ASC' },
      });
      if (first) thumbnailUrl = `/uploads/${first.path}`;
    }

    const mediaRows = await this.media.find({
      where: { postId: post.id },
      order: { sortOrder: 'ASC' },
    });

    return {
      videoId: post.id,
      postId: post.id,
      cityId: post.cityId!,
      cityNameEn: city?.nameEn ?? post.city ?? '',
      cityNameAr: city?.nameAr ?? post.city ?? '',
      district: post.district ?? post.street,
      propertyType: post.propertyType,
      title: post.description?.slice(0, 120) || post.propertyType || 'Property',
      description: post.description ?? null,
      price: post.price == null ? null : Number(post.price),
      thumbnailUrl,
      advertiserId: post.advertiserId,
      advertiserUsername: advertiser?.username ?? '',
      status: 'PUBLISHED',
      publishedAt: (post.publishedAt ?? post.createdAt).toISOString(),
      media: mediaRows.map((m) => ({
        id: m.id,
        kind: m.kind,
        url: `/uploads/${m.path}`,
        sortOrder: m.sortOrder,
      })),
    };
  }
}
