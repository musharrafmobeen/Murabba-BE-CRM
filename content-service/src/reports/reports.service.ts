import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThan, QueryFailedError, Repository } from 'typeorm';
import type { AuthUser } from '../auth/auth-user.entity.js';
import { AppError, ErrorCode, getCopy, type CopyKey } from '../common/errors.js';
import { addMs } from '../common/utils.js';
import { PostMedia } from '../posts/post-media.entity.js';
import { Post } from '../posts/post.entity.js';
import { EngagementSyncService } from '../search/engagement-sync.service.js';
import {
  REPORT_MESSAGE_MAX,
  REPORT_RATE_LIMIT,
  REPORT_RATE_WINDOW_MS,
} from './reports.constants.js';
import type { CreateVideoReportDto } from './reports.dto.js';
import {
  REPORT_CATEGORIES,
  VideoReport,
  type ReportCategory,
  type ReportStatus,
} from './video-report.entity.js';

const CATEGORY_LABEL: Record<ReportCategory, CopyKey> = {
  SPAM_MISLEADING: 'REPORT_CATEGORY_SPAM_MISLEADING',
  INAPPROPRIATE: 'REPORT_CATEGORY_INAPPROPRIATE',
  FRAUD_SCAM: 'REPORT_CATEGORY_FRAUD_SCAM',
  OTHER: 'REPORT_CATEGORY_OTHER',
};

/** MVP user-facing statuses (ticket: Pending / Resolved). */
export type MyReportStatus = 'PENDING' | 'RESOLVED';

export type ReportMeta = {
  ip?: string | null;
  userAgent?: string | null;
};

@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

  constructor(
    @InjectRepository(VideoReport)
    private readonly reports: Repository<VideoReport>,
    @InjectRepository(Post)
    private readonly posts: Repository<Post>,
    @InjectRepository(PostMedia)
    private readonly media: Repository<PostMedia>,
    private readonly engagement: EngagementSyncService,
  ) {}

  categories() {
    return {
      categories: REPORT_CATEGORIES.map((value) => ({
        value,
        label: getCopy(CATEGORY_LABEL[value]),
      })),
    };
  }

  async create(
    user: AuthUser,
    videoId: string,
    dto: CreateVideoReportDto,
    meta: ReportMeta = {},
  ) {
    await this.requirePublishedVideo(videoId);
    await this.assertNotRateLimited(user.id);

    const category = dto.category;
    if (!category || !REPORT_CATEGORIES.includes(category)) {
      throw new AppError(ErrorCode.REPORT_CATEGORY_REQUIRED, HttpStatus.BAD_REQUEST);
    }

    const message = sanitizeMessage(dto.message);
    if (category === 'OTHER' && !message) {
      throw new AppError(
        ErrorCode.REPORT_OTHER_DETAILS_REQUIRED,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (message && message.length > REPORT_MESSAGE_MAX) {
      throw new AppError(ErrorCode.REPORT_MESSAGE_TOO_LONG, HttpStatus.BAD_REQUEST);
    }

    const existing = await this.reports.findOne({
      where: { videoId, reporterId: user.id },
    });
    if (existing) {
      throw new AppError(ErrorCode.REPORT_ALREADY_EXISTS, HttpStatus.CONFLICT);
    }

    const row = this.reports.create({
      videoId,
      reporterId: user.id,
      category,
      message: message || null,
      status: 'OPEN',
      ip: meta.ip?.slice(0, 64) || null,
      userAgent: meta.userAgent?.slice(0, 512) || null,
    });

    try {
      const saved = await this.reports.save(row);
      this.logger.log(
        `Video report ${saved.id} video=${videoId} reporter=${user.id} category=${category}`,
      );
      await this.engagement.syncReport({
        id: saved.id,
        videoId: saved.videoId,
        reporterId: saved.reporterId,
        category: saved.category,
        message: saved.message,
        status: saved.status,
        createdAt: saved.createdAt,
      });
      return {
        ok: true,
        id: saved.id,
        videoId: saved.videoId,
        category: saved.category,
        status: toMyStatus(saved.status),
        createdAt: saved.createdAt.toISOString(),
        message: getCopy('REPORT_THANKS'),
      };
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new AppError(ErrorCode.REPORT_ALREADY_EXISTS, HttpStatus.CONFLICT);
      }
      throw error;
    }
  }

  /**
   * Settings → My Reports.
   * Only the reporter's own rows; no moderator notes.
   */
  async listMine(
    user: AuthUser,
    opts: { limit?: string; offset?: string } = {},
  ) {
    const limit = clampInt(opts.limit, 20, 1, 50);
    const offset = clampInt(opts.offset, 0, 0, 10_000);

    const [rows, total] = await this.reports.findAndCount({
      where: { reporterId: user.id },
      order: { createdAt: 'DESC' },
      take: limit,
      skip: offset,
    });

    if (!rows.length) {
      return {
        items: [],
        total: 0,
        limit,
        offset,
        empty: getCopy('REPORTS_EMPTY'),
      };
    }

    const videoIds = [...new Set(rows.map((r) => r.videoId))];
    const posts = await this.posts.find({ where: { id: In(videoIds) } });
    const postById = new Map(posts.map((p) => [p.id, p]));

    const coverIds = posts
      .map((p) => p.coverMediaId)
      .filter((id): id is string => Boolean(id));
    const covers = coverIds.length
      ? await this.media.find({ where: { id: In(coverIds) } })
      : [];
    const coverById = new Map(covers.map((m) => [m.id, m]));

    const firstMedia = await this.media.find({
      where: { postId: In(videoIds) },
      order: { sortOrder: 'ASC' },
    });
    const firstByPost = new Map<string, PostMedia>();
    for (const m of firstMedia) {
      if (!firstByPost.has(m.postId)) firstByPost.set(m.postId, m);
    }

    const items = rows.map((r) => {
      const status = toMyStatus(r.status);
      const post = postById.get(r.videoId);
      const available = post?.status === 'PUBLISHED';

      let thumbnailUrl: string | null = null;
      let title: string | null = null;
      let descriptionSnippet: string | null = null;

      if (post) {
        title =
          post.description?.slice(0, 120) ||
          post.propertyType ||
          'Property';
        descriptionSnippet = post.description
          ? post.description.slice(0, 160)
          : null;
        if (post.coverMediaId && coverById.get(post.coverMediaId)) {
          thumbnailUrl = `/uploads/${coverById.get(post.coverMediaId)!.path}`;
        } else if (firstByPost.get(post.id)) {
          thumbnailUrl = `/uploads/${firstByPost.get(post.id)!.path}`;
        }
      }

      return {
        id: r.id,
        videoId: r.videoId,
        category: r.category,
        categoryLabel: getCopy(CATEGORY_LABEL[r.category]),
        status,
        statusLabel: getCopy(
          status === 'PENDING'
            ? 'REPORT_STATUS_PENDING'
            : 'REPORT_STATUS_RESOLVED',
        ),
        reportedAt: r.createdAt.toISOString(),
        message: r.message ?? null,
        videoAvailable: available,
        video: available
          ? {
              videoId: r.videoId,
              title,
              descriptionSnippet,
              thumbnailUrl,
            }
          : null,
        unavailableMessage: available
          ? null
          : getCopy('REPORT_VIDEO_UNAVAILABLE'),
      };
    });

    return { items, total, limit, offset };
  }

  /** Moderation queue: open reports, newest first. */
  async listOpen(opts: { limit?: string; offset?: string } = {}) {
    const limit = clampInt(opts.limit, 50, 1, 100);
    const offset = clampInt(opts.offset, 0, 0, 10_000);
    const [items, total] = await this.reports.findAndCount({
      where: { status: 'OPEN' },
      order: { createdAt: 'DESC' },
      take: limit,
      skip: offset,
    });
    return {
      items: items.map((r) => ({
        id: r.id,
        videoId: r.videoId,
        reporterId: r.reporterId,
        category: r.category,
        message: r.message,
        status: r.status,
        ip: r.ip,
        userAgent: r.userAgent,
        createdAt: r.createdAt.toISOString(),
      })),
      total,
      limit,
      offset,
    };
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

  private async assertNotRateLimited(reporterId: string) {
    const since = addMs(-REPORT_RATE_WINDOW_MS);
    const count = await this.reports.count({
      where: { reporterId, createdAt: MoreThan(since) },
    });
    if (count >= REPORT_RATE_LIMIT) {
      throw new AppError(
        ErrorCode.REPORT_RATE_LIMITED,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}

/** Internal OPEN → Pending; REVIEWED/DISMISSED → Resolved (MVP). */
function toMyStatus(status: ReportStatus): MyReportStatus {
  return status === 'OPEN' ? 'PENDING' : 'RESOLVED';
}

function sanitizeMessage(raw?: string): string {
  if (!raw) return '';
  return raw
    .replace(/<[^>]*>/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .trim();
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

export type { ReportCategory };
