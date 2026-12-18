import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, Repository } from 'typeorm';
import { AuthUser } from '../auth/auth-user.entity.js';
import { AppError, ErrorCode, getCopy } from '../common/errors.js';
import { addMs } from '../common/utils.js';
import { Post } from '../posts/post.entity.js';
import {
  DEAL_CLICK_RATE_LIMIT,
  DEAL_CLICK_RATE_WINDOW_MS,
} from './deal.constants.js';
import { DealClick } from './deal-click.entity.js';

@Injectable()
export class DealService {
  constructor(
    @InjectRepository(Post)
    private readonly posts: Repository<Post>,
    @InjectRepository(AuthUser)
    private readonly users: Repository<AuthUser>,
    @InjectRepository(DealClick)
    private readonly clicks: Repository<DealClick>,
  ) {}

  /**
   * Deal contact for a published video’s advertiser.
   * Guests must not reach here (controller enforces login).
   */
  async forVideo(videoId: string, viewer: AuthUser) {
    const post = await this.posts.findOne({ where: { id: videoId } });
    if (!post || post.status !== 'PUBLISHED') {
      throw new AppError(ErrorCode.POST_NOT_FOUND, HttpStatus.NOT_FOUND);
    }

    const advertiser = await this.users.findOne({
      where: { id: post.advertiserId },
    });
    if (!advertiser || advertiser.status !== 'ACTIVE') {
      return unavailable(post.id, post.advertiserId);
    }

    const visible = advertiser.contactVisible !== false;
    const phone = advertiser.phone?.trim() || '';
    if (!visible || !phone) {
      await this.logClick(post.id, post.advertiserId, viewer.id);
      return unavailable(post.id, post.advertiserId);
    }

    await this.logClick(post.id, post.advertiserId, viewer.id);

    const name = advertiser.displayName?.trim() || advertiser.username;
    return {
      available: true as const,
      videoId: post.id,
      advertiserId: advertiser.id,
      name,
      username: advertiser.username,
      city: advertiser.city ?? null,
      phone,
      whatsappUrl: whatsappUrl(phone),
      photoUrl: advertiser.photoPath
        ? `/uploads/${advertiser.photoPath}`
        : null,
      labels: dealLabels(),
    };
  }

  private async logClick(
    videoId: string,
    advertiserId: string,
    viewerId: string,
  ) {
    const since = addMs(-DEAL_CLICK_RATE_WINDOW_MS);
    const recent = await this.clicks.count({
      where: { viewerId, createdAt: MoreThan(since) },
    });
    if (recent >= DEAL_CLICK_RATE_LIMIT) {
      // Still allow reading contact; skip logging under abuse.
      return;
    }
    await this.clicks.save(
      this.clicks.create({ videoId, advertiserId, viewerId }),
    );
  }
}

function unavailable(videoId: string, advertiserId: string) {
  return {
    available: false as const,
    videoId,
    advertiserId,
    message: getCopy('DEAL_CONTACT_UNAVAILABLE'),
    labels: dealLabels(),
  };
}

function whatsappUrl(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return `https://wa.me/${digits}`;
}

function dealLabels() {
  return {
    deal: getCopy('DEAL_BUTTON'),
    name: getCopy('DEAL_LABEL_NAME'),
    city: getCopy('DEAL_LABEL_CITY'),
    whatsapp: getCopy('DEAL_LABEL_WHATSAPP'),
    messageWhatsApp: getCopy('DEAL_MESSAGE_WHATSAPP'),
    copyNumber: getCopy('DEAL_COPY_NUMBER'),
    loginRequired: getCopy('DEAL_LOGIN_REQUIRED'),
    signupPrompt: getCopy('DEAL_SIGNUP_PROMPT'),
  };
}
