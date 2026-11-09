import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AuthUser } from '../auth/auth-user.entity.js';
import { City } from '../cities/city.entity.js';
import { PostMedia } from '../posts/post-media.entity.js';
import { Post } from '../posts/post.entity.js';
import { PostgresVideoIndex } from './postgres-video-index.js';
import type { VideoDocument } from './video-document.js';
import type { VideoStore } from './video-store.js';

@Injectable()
export class PostgresVideoStore implements VideoStore {
  constructor(
    private readonly index: PostgresVideoIndex,
    @InjectRepository(Post)
    private readonly posts: Repository<Post>,
    @InjectRepository(PostMedia)
    private readonly media: Repository<PostMedia>,
    @InjectRepository(City)
    private readonly cities: Repository<City>,
    @InjectRepository(AuthUser)
    private readonly users: Repository<AuthUser>,
  ) {}

  async upsert(_doc: VideoDocument): Promise<void> {}

  async remove(_videoId: string): Promise<void> {}

  async getByIds(ids: string[]): Promise<VideoDocument[]> {
    if (!ids.length) return [];
    const rows = await this.posts.find({
      where: { id: In(ids), status: 'PUBLISHED' },
    });
    const byId = new Map(rows.map((p) => [p.id, p]));
    const ordered = ids.map((id) => byId.get(id)).filter(Boolean) as Post[];
    return Promise.all(ordered.map((p) => this.toDoc(p)));
  }

  async listByCity(
    cityId: string,
    opts: { propertyType?: string; limit: number; offset: number },
  ) {
    return this.index.search({
      cityId,
      propertyType: opts.propertyType,
      limit: opts.limit,
      offset: opts.offset,
    });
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
    return {
      videoId: post.id,
      postId: post.id,
      cityId: post.cityId!,
      cityNameEn: city?.nameEn ?? post.city ?? '',
      cityNameAr: city?.nameAr ?? post.city ?? '',
      district: post.district ?? post.street,
      propertyType: post.propertyType,
      title: post.description?.slice(0, 120) || post.propertyType || 'Property',
      price: post.price == null ? null : Number(post.price),
      thumbnailUrl,
      advertiserId: post.advertiserId,
      advertiserUsername: advertiser?.username ?? '',
      status: 'PUBLISHED',
      publishedAt: (post.publishedAt ?? post.createdAt).toISOString(),
    };
  }
}
