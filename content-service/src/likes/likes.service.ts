import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThan, QueryFailedError, Repository } from 'typeorm';
import type { AuthUser } from '../auth/auth-user.entity.js';
import { AppError, ErrorCode } from '../common/errors.js';
import { addMs } from '../common/utils.js';
import { Post } from '../posts/post.entity.js';
import { EngagementSyncService } from '../search/engagement-sync.service.js';
import type { VideoDocument } from '../search/video-document.js';
import { VIDEO_STORE, type VideoStore } from '../search/video-store.js';
import {
  LIKE_RATE_LIMIT,
  LIKE_RATE_WINDOW_MS,
  LIKED_LIST_DEFAULT_LIMIT,
  LIKED_LIST_MAX_LIMIT,
} from './likes.constants.js';
import { VideoLike } from './video-like.entity.js';

@Injectable()
export class LikesService {
  constructor(
    @InjectRepository(VideoLike)
    private readonly likes: Repository<VideoLike>,
    @InjectRepository(Post)
    private readonly posts: Repository<Post>,
    @Inject(VIDEO_STORE) private readonly store: VideoStore,
    private readonly engagement: EngagementSyncService,
  ) {}

  async status(videoId: string, viewerId?: string) {
    await this.requirePublishedVideo(videoId);
    const likeCount = await this.likes.count({ where: { videoId } });
    let liked = false;
    if (viewerId) {
      const mine = await this.likes.findOne({
        where: { videoId, userId: viewerId },
      });
      liked = Boolean(mine);
    }
    return { videoId, liked, likeCount };
  }

  /** Idempotent like. */
  async like(user: AuthUser, videoId: string) {
    await this.requirePublishedVideo(videoId);
    await this.assertNotRateLimited(user.id);

    const existing = await this.likes.findOne({
      where: { videoId, userId: user.id },
    });
    if (!existing) {
      try {
        const saved = await this.likes.save(
          this.likes.create({ videoId, userId: user.id }),
        );
        const likeCount = await this.likes.count({ where: { videoId } });
        await this.engagement.syncLike({
          videoId,
          userId: user.id,
          likedAt: saved.createdAt,
          likeCount,
        });
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
      }
    }

    return this.status(videoId, user.id);
  }

  /** Idempotent unlike. */
  async unlike(user: AuthUser, videoId: string) {
    await this.requirePublishedVideo(videoId);
    await this.assertNotRateLimited(user.id);
    await this.likes.delete({ videoId, userId: user.id });
    const likeCount = await this.likes.count({ where: { videoId } });
    await this.engagement.syncUnlike({
      videoId,
      userId: user.id,
      likeCount,
    });
    return this.status(videoId, user.id);
  }

  /** Toggle like/unlike for optimistic FE sync. */
  async toggle(user: AuthUser, videoId: string) {
    await this.requirePublishedVideo(videoId);
    await this.assertNotRateLimited(user.id);
    const existing = await this.likes.findOne({
      where: { videoId, userId: user.id },
    });
    if (existing) {
      await this.likes.delete({ id: existing.id });
      const likeCount = await this.likes.count({ where: { videoId } });
      await this.engagement.syncUnlike({
        videoId,
        userId: user.id,
        likeCount,
      });
      return this.status(videoId, user.id);
    }
    return this.like(user, videoId);
  }

  async listMine(
    user: AuthUser,
    opts: { limit?: string; offset?: string } = {},
  ) {
    const limit = clampInt(
      opts.limit,
      LIKED_LIST_DEFAULT_LIMIT,
      1,
      LIKED_LIST_MAX_LIMIT,
    );
    const offset = clampInt(opts.offset, 0, 0, 10_000);

    const [rows, total] = await this.likes.findAndCount({
      where: { userId: user.id },
      order: { createdAt: 'DESC' },
      take: limit,
      skip: offset,
    });

    const ids = rows.map((r) => r.videoId);
    const docs = ids.length ? await this.store.getByIds(ids) : [];
    const byId = new Map(docs.map((d) => [d.videoId, d]));
    const likedAt = new Map(rows.map((r) => [r.videoId, r.createdAt]));

    const items = ids
      .map((id) => {
        const doc = byId.get(id);
        if (!doc) return null;
        return {
          ...presentVideo(doc),
          likedAt: (likedAt.get(id) ?? new Date()).toISOString(),
          liked: true,
        };
      })
      .filter(Boolean);

    return { items, total, limit, offset };
  }

  async countsForVideos(videoIds: string[]): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (!videoIds.length) return map;
    for (const id of videoIds) map.set(id, 0);
    const grouped = await this.likes
      .createQueryBuilder('l')
      .select('l.videoId', 'videoId')
      .addSelect('COUNT(*)', 'cnt')
      .where('l.videoId IN (:...ids)', { ids: videoIds })
      .groupBy('l.videoId')
      .getRawMany<{ videoId: string; cnt: string }>();
    for (const g of grouped) {
      map.set(g.videoId, Number(g.cnt));
    }
    return map;
  }

  async likedSetForUser(
    userId: string,
    videoIds: string[],
  ): Promise<Set<string>> {
    if (!videoIds.length) return new Set();
    const rows = await this.likes.find({
      where: { userId, videoId: In(videoIds) },
      select: { videoId: true },
    });
    return new Set(rows.map((r) => r.videoId));
  }

  private async requirePublishedVideo(videoId: string) {
    const post = await this.posts.findOne({
      where: { id: videoId, status: 'PUBLISHED' },
    });
    if (!post) {
      throw new AppError(ErrorCode.POST_NOT_FOUND, HttpStatus.NOT_FOUND);
    }
    return post;
  }

  private async assertNotRateLimited(userId: string) {
    const since = addMs(-LIKE_RATE_WINDOW_MS);
    const count = await this.likes.count({
      where: { userId, createdAt: MoreThan(since) },
    });
    // Count recent like *creates*; unlike deletes don't inflate this.
    // Also count toggles via like creates in window is enough for spam.
    if (count >= LIKE_RATE_LIMIT) {
      throw new AppError(ErrorCode.LIKE_RATE_LIMITED, HttpStatus.TOO_MANY_REQUESTS);
    }
  }
}

function presentVideo(v: VideoDocument) {
  return {
    videoId: v.videoId,
    postId: v.postId,
    title: v.title,
    thumbnailUrl: v.thumbnailUrl,
    cityId: v.cityId,
    city: v.cityNameEn,
    cityAr: v.cityNameAr,
    district: v.district,
    price: v.price,
    propertyType: v.propertyType,
    advertiserId: v.advertiserId,
    advertiserUsername: v.advertiserUsername,
  };
}

function isUniqueViolation(error: unknown): boolean {
  if (!(error instanceof QueryFailedError)) return false;
  const code = (error as unknown as { code?: string }).code;
  return code === '23505';
}

function clampInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  const n = raw == null || raw === '' ? fallback : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}
