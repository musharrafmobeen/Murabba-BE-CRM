import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, MoreThan, Repository } from 'typeorm';
import type { AuthUser } from '../auth/auth-user.entity.js';
import { AuthUser as AuthUserEntity } from '../auth/auth-user.entity.js';
import { AppError, ErrorCode } from '../common/errors.js';
import { addMs } from '../common/utils.js';
import { Post } from '../posts/post.entity.js';
import { EngagementSyncService } from '../search/engagement-sync.service.js';
import {
  CommentReaction,
  REACTION_TYPES,
  type ReactionType,
} from './comment-reaction.entity.js';
import { VideoComment } from './comment.entity.js';
import {
  COMMENT_LIST_DEFAULT_LIMIT,
  COMMENT_LIST_MAX_LIMIT,
  COMMENT_MAX,
  COMMENT_MIN,
  COMMENT_RATE_LIMIT,
  COMMENT_RATE_WINDOW_MS,
} from './comments.constants.js';
import type { CreateCommentDto, SetReactionDto } from './comments.dto.js';
import { containsProfanity, sanitizeCommentBody } from './profanity.js';

type AuthorPublic = {
  id: string;
  username: string;
  displayName: string | null;
  photoUrl: string | null;
  isDeleted: boolean;
};

type ReactionCounts = Record<ReactionType, number>;

export type CommentPublic = {
  id: string;
  videoId: string;
  parentId: string | null;
  body: string;
  createdAt: string;
  author: AuthorPublic;
  replyCount: number;
  reactionCounts: ReactionCounts;
  myReaction: ReactionType | null;
  replies?: CommentPublic[];
};

@Injectable()
export class CommentsService {
  constructor(
    @InjectRepository(VideoComment)
    private readonly comments: Repository<VideoComment>,
    @InjectRepository(CommentReaction)
    private readonly reactions: Repository<CommentReaction>,
    @InjectRepository(Post)
    private readonly posts: Repository<Post>,
    @InjectRepository(AuthUserEntity)
    private readonly users: Repository<AuthUserEntity>,
    private readonly engagement: EngagementSyncService,
  ) {}

  async list(
    videoId: string,
    opts: { limit?: string; offset?: string; viewerId?: string } = {},
  ) {
    await this.requirePublishedVideo(videoId);
    const limit = clampInt(
      opts.limit,
      COMMENT_LIST_DEFAULT_LIMIT,
      1,
      COMMENT_LIST_MAX_LIMIT,
    );
    const offset = clampInt(opts.offset, 0, 0, 10_000);

    const [roots, total] = await this.comments.findAndCount({
      where: {
        videoId,
        parentId: IsNull(),
        status: 'ACTIVE',
        deletedAt: IsNull(),
      },
      order: { createdAt: 'DESC' },
      take: limit,
      skip: offset,
    });

    const rootIds = roots.map((c) => c.id);
    const replies =
      rootIds.length === 0
        ? []
        : await this.comments.find({
            where: {
              videoId,
              parentId: In(rootIds),
              status: 'ACTIVE',
              deletedAt: IsNull(),
            },
            order: { createdAt: 'ASC' },
          });

    const all = [...roots, ...replies];
    const presented = await this.presentMany(all, opts.viewerId);
    const byParent = new Map<string, CommentPublic[]>();
    for (const item of presented) {
      if (!item.parentId) continue;
      const list = byParent.get(item.parentId) ?? [];
      list.push(item);
      byParent.set(item.parentId, list);
    }

    const items = presented
      .filter((c) => !c.parentId)
      .map((c) => ({
        ...c,
        replies: byParent.get(c.id) ?? [],
        replyCount: (byParent.get(c.id) ?? []).length,
      }));

    return { items, total, limit, offset };
  }

  async create(user: AuthUser, videoId: string, dto: CreateCommentDto) {
    await this.requirePublishedVideo(videoId);
    await this.assertNotRateLimited(user.id);

    const body = sanitizeCommentBody(dto.body ?? '');
    this.assertBodyValid(body);

    let parentId: string | null = null;
    if (dto.parentId) {
      const parent = await this.comments.findOne({
        where: {
          id: dto.parentId,
          videoId,
          status: 'ACTIVE',
          deletedAt: IsNull(),
        },
      });
      if (!parent) {
        throw new AppError(ErrorCode.COMMENT_NOT_FOUND, HttpStatus.NOT_FOUND);
      }
      // 1-level only: replies attach to top-level comments.
      if (parent.parentId) {
        throw new AppError(
          ErrorCode.COMMENT_REPLY_DEPTH,
          HttpStatus.BAD_REQUEST,
        );
      }
      parentId = parent.id;
    }

    if (containsProfanity(body)) {
      throw new AppError(ErrorCode.COMMENT_PROFANITY, HttpStatus.BAD_REQUEST);
    }

    const row = this.comments.create({
      videoId,
      userId: user.id,
      parentId,
      body,
      status: 'ACTIVE',
      deletedAt: null,
    });
    const saved = await this.comments.save(row);
    const commentCount = await this.activeCommentCount(videoId);
    await this.engagement.syncComment({
      id: saved.id,
      videoId: saved.videoId,
      userId: saved.userId,
      parentId: saved.parentId,
      body: saved.body,
      status: 'ACTIVE',
      createdAt: saved.createdAt,
      commentCount,
    });
    const [presented] = await this.presentMany([saved], user.id);
    return presented;
  }

  async remove(user: AuthUser, videoId: string, commentId: string) {
    const row = await this.comments.findOne({
      where: { id: commentId, videoId },
    });
    if (!row || row.status === 'DELETED' || row.deletedAt) {
      throw new AppError(ErrorCode.COMMENT_NOT_FOUND, HttpStatus.NOT_FOUND);
    }
    if (row.userId !== user.id) {
      throw new AppError(ErrorCode.COMMENT_FORBIDDEN, HttpStatus.FORBIDDEN);
    }

    row.status = 'DELETED';
    row.deletedAt = new Date();
    await this.comments.save(row);
    const commentCount = await this.activeCommentCount(videoId);
    await this.engagement.syncCommentDeleted({
      id: row.id,
      videoId: row.videoId,
      userId: row.userId,
      parentId: row.parentId,
      createdAt: row.createdAt,
      commentCount,
    });
    return { ok: true, id: commentId };
  }

  async setReaction(
    user: AuthUser,
    videoId: string,
    commentId: string,
    dto: SetReactionDto,
  ) {
    const comment = await this.requireActiveComment(videoId, commentId);
    const type = dto.type;
    if (!REACTION_TYPES.includes(type)) {
      throw new AppError(ErrorCode.COMMENT_REACTION_INVALID, HttpStatus.BAD_REQUEST);
    }

    let row = await this.reactions.findOne({
      where: { commentId: comment.id, userId: user.id },
    });
    if (row) {
      row.type = type;
    } else {
      row = this.reactions.create({
        commentId: comment.id,
        userId: user.id,
        type,
      });
    }
    await this.reactions.save(row);
    await this.engagement.syncReaction({
      commentId: comment.id,
      userId: user.id,
      type,
    });

    const [presented] = await this.presentMany([comment], user.id);
    return presented;
  }

  async clearReaction(user: AuthUser, videoId: string, commentId: string) {
    const comment = await this.requireActiveComment(videoId, commentId);
    await this.reactions.delete({ commentId: comment.id, userId: user.id });
    await this.engagement.syncReactionCleared({
      commentId: comment.id,
      userId: user.id,
    });
    const [presented] = await this.presentMany([comment], user.id);
    return presented;
  }

  private activeCommentCount(videoId: string) {
    return this.comments.count({
      where: { videoId, status: 'ACTIVE', deletedAt: IsNull() },
    });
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

  private async requireActiveComment(videoId: string, commentId: string) {
    const comment = await this.comments.findOne({
      where: {
        id: commentId,
        videoId,
        status: 'ACTIVE',
        deletedAt: IsNull(),
      },
    });
    if (!comment) {
      throw new AppError(ErrorCode.COMMENT_NOT_FOUND, HttpStatus.NOT_FOUND);
    }
    return comment;
  }

  private assertBodyValid(body: string) {
    if (!body || body.length < COMMENT_MIN) {
      throw new AppError(ErrorCode.COMMENT_EMPTY, HttpStatus.BAD_REQUEST);
    }
    if (body.length > COMMENT_MAX) {
      throw new AppError(ErrorCode.COMMENT_TOO_LONG, HttpStatus.BAD_REQUEST);
    }
  }

  private async assertNotRateLimited(userId: string) {
    const since = addMs(-COMMENT_RATE_WINDOW_MS);
    const count = await this.comments.count({
      where: { userId, createdAt: MoreThan(since) },
    });
    if (count >= COMMENT_RATE_LIMIT) {
      throw new AppError(
        ErrorCode.COMMENT_RATE_LIMITED,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async presentMany(
    rows: VideoComment[],
    viewerId?: string,
  ): Promise<CommentPublic[]> {
    if (rows.length === 0) return [];

    const userIds = [...new Set(rows.map((r) => r.userId))];
    const commentIds = rows.map((r) => r.id);

    const authors = await this.users.find({ where: { id: In(userIds) } });
    const authorMap = new Map(authors.map((u) => [u.id, u]));

    const reactionRows = await this.reactions.find({
      where: { commentId: In(commentIds) },
    });

    const counts = new Map<string, ReactionCounts>();
    const mine = new Map<string, ReactionType>();
    for (const id of commentIds) {
      counts.set(id, emptyCounts());
    }
    for (const r of reactionRows) {
      const bucket = counts.get(r.commentId) ?? emptyCounts();
      bucket[r.type] += 1;
      counts.set(r.commentId, bucket);
      if (viewerId && r.userId === viewerId) {
        mine.set(r.commentId, r.type);
      }
    }

    const replyCounts = new Map<string, number>();
    const topIds = rows.filter((r) => !r.parentId).map((r) => r.id);
    if (topIds.length) {
      const grouped = await this.comments
        .createQueryBuilder('c')
        .select('c.parentId', 'parentId')
        .addSelect('COUNT(*)', 'cnt')
        .where('c.parentId IN (:...ids)', { ids: topIds })
        .andWhere('c.status = :status', { status: 'ACTIVE' })
        .andWhere('c.deletedAt IS NULL')
        .groupBy('c.parentId')
        .getRawMany<{ parentId: string; cnt: string }>();
      for (const g of grouped) {
        replyCounts.set(g.parentId, Number(g.cnt));
      }
    }

    return rows.map((row) => ({
      id: row.id,
      videoId: row.videoId,
      parentId: row.parentId,
      body: row.body,
      createdAt: row.createdAt.toISOString(),
      author: this.toAuthor(authorMap.get(row.userId), row.userId),
      replyCount: replyCounts.get(row.id) ?? 0,
      reactionCounts: counts.get(row.id) ?? emptyCounts(),
      myReaction: mine.get(row.id) ?? null,
    }));
  }

  private toAuthor(user: AuthUserEntity | undefined, userId: string): AuthorPublic {
    if (!user || user.status === 'INACTIVE') {
      return {
        id: userId,
        username: user?.isAdvertiser
          ? 'Deleted Advertiser'
          : 'Deleted User',
        displayName: null,
        photoUrl: null,
        isDeleted: true,
      };
    }
    return {
      id: user.id,
      username: user.username,
      displayName: user.displayName ?? null,
      photoUrl: user.photoPath ? `/uploads/${user.photoPath}` : null,
      isDeleted: false,
    };
  }
}

function emptyCounts(): ReactionCounts {
  return { LIKE: 0, LOVE: 0, LAUGH: 0, WOW: 0, SAD: 0 };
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
