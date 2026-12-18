import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthUser } from '../auth/auth-user.entity.js';
import { City } from '../cities/city.entity.js';
import { VideoComment } from '../comments/comment.entity.js';
import { VideoLike } from '../likes/video-like.entity.js';
import { thumbnailUrlFor } from '../posts/media-url.js';
import { PostMedia } from '../posts/post-media.entity.js';
import { Post } from '../posts/post.entity.js';
import { PostTag } from '../tags/post-tag.entity.js';
import { PURPOSE_AD_TYPES } from '../timeline/timeline.filters.js';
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
    @InjectRepository(PostTag)
    private readonly postTags: Repository<PostTag>,
    @InjectRepository(VideoLike)
    private readonly likes: Repository<VideoLike>,
    @InjectRepository(VideoComment)
    private readonly comments: Repository<VideoComment>,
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
    if (query.purpose) {
      qb.andWhere('LOWER(COALESCE(p.adType, \'\')) IN (:...adTypes)', {
        adTypes: PURPOSE_AD_TYPES[query.purpose],
      });
    }
    if (query.minPrice != null) {
      qb.andWhere('p.price::numeric >= :minPrice', { minPrice: query.minPrice });
    }
    if (query.maxPrice != null) {
      qb.andWhere('p.price::numeric <= :maxPrice', { maxPrice: query.maxPrice });
    }
    if (query.minAreaSqm != null) {
      qb.andWhere('p."areaSqm"::numeric >= :minAreaSqm', {
        minAreaSqm: query.minAreaSqm,
      });
    }
    if (query.maxAreaSqm != null) {
      qb.andWhere('p."areaSqm"::numeric <= :maxAreaSqm', {
        maxAreaSqm: query.maxAreaSqm,
      });
    }
    if (query.q?.trim()) {
      const pattern = `%${query.q.trim()}%`;
      qb.andWhere(
        `(p.description ILIKE :pattern OR p.propertyType ILIKE :pattern OR p.district ILIKE :pattern OR p.city ILIKE :pattern)`,
        { pattern },
      );
    }

    const tagSlugs = (query.tags ?? []).map((t) => t.toLowerCase()).filter(Boolean);
    if (tagSlugs.length) {
      if ((query.tagMode ?? 'ANY') === 'ALL') {
        qb.andWhere(
          `p.id IN (
            SELECT pt."postId" FROM post_tags pt
            INNER JOIN tags t ON t.id = pt."tagId"
            WHERE t.slug IN (:...tagSlugs)
            GROUP BY pt."postId"
            HAVING COUNT(DISTINCT t.slug) = :tagNeed
          )`,
          { tagSlugs, tagNeed: tagSlugs.length },
        );
      } else {
        qb.andWhere(
          `p.id IN (
            SELECT pt."postId" FROM post_tags pt
            INNER JOIN tags t ON t.id = pt."tagId"
            WHERE t.slug IN (:...tagSlugs)
          )`,
          { tagSlugs },
        );
      }
    }

    const sort = query.sort ?? 'newest';
    if (sort === 'liked') {
      qb.addSelect(
        `(SELECT COUNT(*) FROM video_likes vl WHERE vl."videoId" = p.id)`,
        'like_sort',
      );
      qb.orderBy('like_sort', 'DESC').addOrderBy('p.publishedAt', 'DESC');
    } else if (sort === 'viewed') {
      qb.orderBy('p.viewCount', 'DESC').addOrderBy('p.publishedAt', 'DESC');
    } else {
      qb.orderBy('p.publishedAt', 'DESC');
    }

    const total = await qb.clone().getCount();
    const rows = await qb.skip(query.offset).take(query.limit).getMany();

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
    const mediaRows = await this.media.find({
      where: { postId: post.id },
      order: { sortOrder: 'ASC' },
    });
    const thumbnailUrl = thumbnailUrlFor(post.coverMediaId, mediaRows);

    const links = await this.postTags.find({
      where: { postId: post.id },
      relations: { tag: true },
    });
    const tagSlugs = links.map((l) => l.tag?.slug).filter(Boolean) as string[];

    const [likeCount, commentCount] = await Promise.all([
      this.likes.count({ where: { videoId: post.id } }),
      this.comments.count({ where: { videoId: post.id, status: 'ACTIVE' } }),
    ]);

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
      areaSqm: post.areaSqm == null ? null : Number(post.areaSqm),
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
      likeCount,
      commentCount,
      viewCount: post.viewCount ?? 0,
      tags: tagSlugs,
    };
  }
}
