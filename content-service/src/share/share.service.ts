import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, Repository } from 'typeorm';
import type { AuthUser } from '../auth/auth-user.entity.js';
import { AppError, ErrorCode, getCopy } from '../common/errors.js';
import { addMs } from '../common/utils.js';
import { PostMedia } from '../posts/post-media.entity.js';
import { Post } from '../posts/post.entity.js';
import {
  SHARE_DEVICE_ID_PATTERN,
  SHARE_RATE_LIMIT,
  SHARE_RATE_WINDOW_MS,
} from './share.constants.js';
import { VideoShare } from './video-share.entity.js';

export type ShareViewer = {
  user?: AuthUser;
  deviceId?: string;
};

@Injectable()
export class ShareService {
  constructor(
    @InjectRepository(Post)
    private readonly posts: Repository<Post>,
    @InjectRepository(PostMedia)
    private readonly media: Repository<PostMedia>,
    @InjectRepository(VideoShare)
    private readonly shares: Repository<VideoShare>,
    private readonly config: ConfigService,
  ) {}

  /** Share sheet payload for a published video. Guests allowed. */
  async payload(videoId: string) {
    const post = await this.requirePublished(videoId);
    return this.present(post);
  }

  /**
   * Record a share tap and return the same payload.
   * Guests and logged-in users may share. Unpublished videos cannot be shared.
   */
  async record(videoId: string, viewer: ShareViewer) {
    const post = await this.requirePublished(videoId);
    const deviceId = parseDeviceId(viewer.deviceId);
    const counted = await this.tryLog(post, viewer.user?.id, deviceId);
    if (counted) {
      await this.posts.increment({ id: post.id }, 'shareCount', 1);
      post.shareCount = (post.shareCount ?? 0) + 1;
    }
    return {
      ...(await this.present(post)),
      recorded: counted,
    };
  }

  /** Public HTML fallback with Open Graph / Twitter tags. */
  async pageHtml(videoId: string) {
    const post = await this.requirePublished(videoId);
    const body = await this.present(post);
    const title = escapeHtml(body.preview.title);
    const description = escapeHtml(body.preview.description);
    const image = escapeHtml(body.preview.imageUrl ?? '');
    const url = escapeHtml(body.shareUrl);
    const openInApp = escapeHtml(body.labels.openInApp.en);
    const imageTag = image
      ? `<meta property="og:image" content="${image}" />
  <meta name="twitter:image" content="${image}" />`
      : '';

    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <meta name="description" content="${description}" />
  <meta property="og:type" content="video.other" />
  <meta property="og:site_name" content="Metr" />
  <meta property="og:title" content="${title}" />
  <meta property="og:description" content="${description}" />
  <meta property="og:url" content="${url}" />
  ${imageTag}
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${title}" />
  <meta name="twitter:description" content="${description}" />
</head>
<body>
  <h1>${title}</h1>
  <p>${description}</p>
  <p>${openInApp}</p>
</body>
</html>`;
  }

  private async requirePublished(videoId: string) {
    const post = await this.posts.findOne({
      where: { id: videoId },
      relations: { media: true },
    });
    if (!post || post.status !== 'PUBLISHED') {
      throw new AppError(ErrorCode.POST_NOT_FOUND, HttpStatus.NOT_FOUND);
    }
    return post;
  }

  private async present(post: Post) {
    const thumbnailPath = await this.thumbnailPath(post);
    const title =
      post.description?.trim().slice(0, 120) ||
      post.propertyType?.trim() ||
      'Property';
    const description =
      post.description?.trim() ||
      [post.propertyType, post.city].filter(Boolean).join(' · ') ||
      title;
    const sharePath = `/video/${post.id}`;
    const shareBase = trimSlash(
      this.config.get<string>('SHARE_BASE_URL') || 'http://localhost:3001',
    );
    const contentBase = trimSlash(
      this.config.get<string>('CONTENT_PUBLIC_URL') ||
        `http://localhost:${this.config.get<number>('HTTP_PORT') || 3001}`,
    );

    return {
      shareable: true as const,
      videoId: post.id,
      sharePath,
      shareUrl: `${shareBase}${sharePath}`,
      shareCount: post.shareCount ?? 0,
      preview: {
        title,
        description,
        thumbnailUrl: thumbnailPath,
        imageUrl: thumbnailPath ? `${contentBase}${thumbnailPath}` : null,
        siteName: 'Metr',
      },
      labels: shareLabels(),
    };
  }

  private async thumbnailPath(post: Post) {
    const mediaRows = [...(post.media ?? [])].sort(
      (a, b) => a.sortOrder - b.sortOrder,
    );
    if (post.coverMediaId) {
      const cover =
        mediaRows.find((m) => m.id === post.coverMediaId) ??
        (await this.media.findOne({ where: { id: post.coverMediaId } }));
      if (cover) return `/uploads/${cover.path}`;
    }
    if (mediaRows[0]) return `/uploads/${mediaRows[0].path}`;
    return null;
  }

  private async tryLog(
    post: Post,
    viewerId: string | undefined,
    deviceId: string | undefined,
  ) {
    const since = addMs(-SHARE_RATE_WINDOW_MS);
    if (viewerId) {
      const recent = await this.shares.count({
        where: { viewerId, createdAt: MoreThan(since) },
      });
      if (recent >= SHARE_RATE_LIMIT) return false;
    } else if (deviceId) {
      const recent = await this.shares.count({
        where: { deviceId, createdAt: MoreThan(since) },
      });
      if (recent >= SHARE_RATE_LIMIT) return false;
    }

    await this.shares.save(
      this.shares.create({
        videoId: post.id,
        advertiserId: post.advertiserId,
        viewerId: viewerId ?? null,
        deviceId: deviceId ?? null,
      }),
    );
    return true;
  }
}

function shareLabels() {
  return {
    share: getCopy('SHARE_BUTTON'),
    copied: getCopy('SHARE_LINK_COPIED'),
    failed: getCopy('SHARE_FAILED'),
    openInApp: getCopy('SHARE_OPEN_IN_APP'),
  };
}

function parseDeviceId(raw?: string): string | undefined {
  const v = raw?.trim();
  if (!v) return undefined;
  if (!SHARE_DEVICE_ID_PATTERN.test(v)) {
    throw new AppError(ErrorCode.SHARE_DEVICE_INVALID, HttpStatus.BAD_REQUEST);
  }
  return v;
}

function trimSlash(value: string) {
  return value.replace(/\/+$/, '');
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
