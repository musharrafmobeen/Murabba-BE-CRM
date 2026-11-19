import { Injectable, Logger } from '@nestjs/common';
import type { ReactionType } from '../comments/comment-reaction.entity.js';
import type { ReportCategory } from '../reports/video-report.entity.js';
import { ScyllaVideoStore } from './scylla-video-store.js';

/**
 * Dual-writes post engagement to Scylla when connected.
 * Postgres remains canonical; no-op if Scylla is disabled.
 */
@Injectable()
export class EngagementSyncService {
  private readonly logger = new Logger(EngagementSyncService.name);

  constructor(private readonly scylla: ScyllaVideoStore) {}

  enabled() {
    return this.scylla.enabled();
  }

  async syncLike(input: {
    videoId: string;
    userId: string;
    likedAt: Date;
    likeCount: number;
  }) {
    if (!this.scylla.enabled()) return;
    try {
      await this.scylla.upsertLike({
        videoId: input.videoId,
        userId: input.userId,
        likedAt: input.likedAt,
      });
      await this.scylla.setPostLikeCount(input.videoId, input.likeCount);
    } catch (err) {
      this.logger.warn(`Scylla like sync failed: ${String(err)}`);
    }
  }

  async syncUnlike(input: {
    videoId: string;
    userId: string;
    likeCount: number;
  }) {
    if (!this.scylla.enabled()) return;
    try {
      await this.scylla.removeLike(input.videoId, input.userId);
      await this.scylla.setPostLikeCount(input.videoId, input.likeCount);
    } catch (err) {
      this.logger.warn(`Scylla unlike sync failed: ${String(err)}`);
    }
  }

  async syncComment(input: {
    id: string;
    videoId: string;
    userId: string;
    parentId: string | null;
    body: string;
    status: 'ACTIVE' | 'DELETED' | 'FLAGGED';
    createdAt: Date;
    commentCount: number;
  }) {
    if (!this.scylla.enabled()) return;
    try {
      await this.scylla.upsertComment({
        id: input.id,
        videoId: input.videoId,
        userId: input.userId,
        parentId: input.parentId,
        body: input.body,
        status: input.status,
        createdAt: input.createdAt,
      });
      await this.scylla.setPostCommentCount(input.videoId, input.commentCount);
    } catch (err) {
      this.logger.warn(`Scylla comment sync failed: ${String(err)}`);
    }
  }

  async syncCommentDeleted(input: {
    id: string;
    videoId: string;
    userId: string;
    parentId: string | null;
    createdAt: Date;
    commentCount: number;
  }) {
    if (!this.scylla.enabled()) return;
    try {
      await this.scylla.softDeleteComment({
        id: input.id,
        videoId: input.videoId,
        userId: input.userId,
        parentId: input.parentId,
        body: '',
        status: 'DELETED',
        createdAt: input.createdAt,
      });
      await this.scylla.setPostCommentCount(input.videoId, input.commentCount);
    } catch (err) {
      this.logger.warn(`Scylla comment delete sync failed: ${String(err)}`);
    }
  }

  async syncReaction(input: {
    commentId: string;
    userId: string;
    type: ReactionType;
  }) {
    if (!this.scylla.enabled()) return;
    try {
      await this.scylla.upsertCommentReaction({
        commentId: input.commentId,
        userId: input.userId,
        type: input.type,
        updatedAt: new Date(),
      });
    } catch (err) {
      this.logger.warn(`Scylla reaction sync failed: ${String(err)}`);
    }
  }

  async syncReactionCleared(input: { commentId: string; userId: string }) {
    if (!this.scylla.enabled()) return;
    try {
      await this.scylla.removeCommentReaction(input.commentId, input.userId);
    } catch (err) {
      this.logger.warn(`Scylla reaction clear sync failed: ${String(err)}`);
    }
  }

  async syncReport(input: {
    id: string;
    videoId: string;
    reporterId: string;
    category: ReportCategory;
    message: string | null;
    status: string;
    createdAt: Date;
  }) {
    if (!this.scylla.enabled()) return;
    try {
      await this.scylla.upsertReport(input);
    } catch (err) {
      this.logger.warn(`Scylla report sync failed: ${String(err)}`);
    }
  }
}
