import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { AuthUser } from '../auth/auth-user.entity.js';
import { CitiesService } from '../cities/cities.service.js';
import { VideoComment } from '../comments/comment.entity.js';
import { VideoLike } from '../likes/video-like.entity.js';
import { PostMedia } from '../posts/post-media.entity.js';
import type { Post } from '../posts/post.entity.js';
import { TagsService } from '../tags/tags.service.js';
import type { VideoDocument } from './video-document.js';
import { VIDEO_INDEX, type VideoIndex } from './video-index.js';
import { VIDEO_STORE, type VideoStore } from './video-store.js';

@Injectable()
export class PublishSyncService {
  constructor(
    @Inject(VIDEO_INDEX) private readonly index: VideoIndex,
    @Inject(VIDEO_STORE) private readonly store: VideoStore,
    private readonly cities: CitiesService,
    private readonly tags: TagsService,
    @InjectRepository(AuthUser)
    private readonly users: Repository<AuthUser>,
    @InjectRepository(PostMedia)
    private readonly media: Repository<PostMedia>,
    @InjectRepository(VideoLike)
    private readonly likes: Repository<VideoLike>,
    @InjectRepository(VideoComment)
    private readonly comments: Repository<VideoComment>,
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

    const mediaRows =
      post.media?.length
        ? [...post.media].sort((a, b) => a.sortOrder - b.sortOrder)
        : await this.media.find({
            where: { postId: post.id },
            order: { sortOrder: 'ASC' },
          });

    let thumbnailUrl: string | null = null;
    if (post.coverMediaId) {
      const cover = mediaRows.find((m) => m.id === post.coverMediaId);
      if (cover) thumbnailUrl = `/uploads/${cover.path}`;
    }
    if (!thumbnailUrl && mediaRows[0]) {
      thumbnailUrl = `/uploads/${mediaRows[0].path}`;
    }

    const [likeCount, commentCount, tagSlugs] = await Promise.all([
      this.likes.count({ where: { videoId: post.id } }),
      this.comments.count({
        where: {
          videoId: post.id,
          status: 'ACTIVE',
          deletedAt: IsNull(),
        },
      }),
      this.tags.slugsForPost(post.id),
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
      thumbnailUrl,
      advertiserId: post.advertiserId,
      advertiserUsername: advertiser?.username ?? '',
      status: 'PUBLISHED',
      publishedAt: (post.publishedAt ?? new Date()).toISOString(),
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
