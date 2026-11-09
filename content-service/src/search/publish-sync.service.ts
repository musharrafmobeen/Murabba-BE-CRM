import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthUser } from '../auth/auth-user.entity.js';
import { CitiesService } from '../cities/cities.service.js';
import { PostMedia } from '../posts/post-media.entity.js';
import type { Post } from '../posts/post.entity.js';
import type { VideoDocument } from './video-document.js';
import { VIDEO_INDEX, type VideoIndex } from './video-index.js';
import { VIDEO_STORE, type VideoStore } from './video-store.js';

@Injectable()
export class PublishSyncService {
  constructor(
    @Inject(VIDEO_INDEX) private readonly index: VideoIndex,
    @Inject(VIDEO_STORE) private readonly store: VideoStore,
    private readonly cities: CitiesService,
    @InjectRepository(AuthUser)
    private readonly users: Repository<AuthUser>,
    @InjectRepository(PostMedia)
    private readonly media: Repository<PostMedia>,
  ) {}

  async syncPublished(post: Post): Promise<VideoDocument> {
    const doc = await this.buildDoc(post);
    await this.store.upsert(doc);
    await this.index.upsert(doc);
    return doc;
  }

  async remove(videoId: string): Promise<void> {
    await this.store.remove(videoId);
    await this.index.remove(videoId);
  }

  private async buildDoc(post: Post): Promise<VideoDocument> {
    const city = post.cityId
      ? await this.cities.requireById(post.cityId)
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
      const first = (post.media ?? []).sort(
        (a, b) => a.sortOrder - b.sortOrder,
      )[0];
      if (first) thumbnailUrl = `/uploads/${first.path}`;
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
      publishedAt: (post.publishedAt ?? new Date()).toISOString(),
    };
  }
}
