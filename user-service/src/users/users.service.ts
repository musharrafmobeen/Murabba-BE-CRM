import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, Repository } from 'typeorm';
import {
  BIO_MAX,
  CITY_MAX,
  DISPLAY_NAME_MAX,
  PHOTO_MAX_BYTES,
  PHOTO_MIME_EXT,
} from '../common/constants.js';
import { AppError, ErrorCode, getErrorMessage } from '../common/errors.js';
import { isValidUsername } from '../common/utils.js';
import { LocalPhotoStore } from './local-photo.store.js';
import type { PhotoFile, UpdateProfileDto } from './profile.dto.js';
import { User } from './user.entity.js';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly photos: LocalPhotoStore,
  ) {}

  findById(id: string): Promise<User | null> {
    return this.users.findOne({ where: { id } });
  }

  findByPhone(phone: string): Promise<User | null> {
    return this.users.findOne({ where: { phone } });
  }

  findByUsername(username: string): Promise<User | null> {
    return this.users.findOne({ where: { username: ILike(username) } });
  }

  isActive(user: User | null | undefined): boolean {
    return Boolean(user && user.status === 'ACTIVE');
  }

  async create(username: string, phone: string): Promise<User> {
    const now = new Date();
    const user = this.users.create({
      username,
      phone,
      status: 'ACTIVE',
      deletedAt: null,
      previousUsername: null,
      isAdvertiser: false,
      termsAcceptedAt: now,
      lastLoginAt: now,
    });
    return this.users.save(user);
  }

  async markLogin(user: User): Promise<User> {
    user.lastLoginAt = new Date();
    return this.users.save(user);
  }

  async bumpTokenVersion(user: User): Promise<void> {
    user.tokenVersion += 1;
    await this.users.save(user);
  }

  /** Update E.164 phone after OTP verification (change-mobile flow). */
  async updatePhone(user: User, phone: string): Promise<User> {
    user.phone = phone;
    return this.users.save(user);
  }

  async updateProfile(user: User, dto: UpdateProfileDto): Promise<User> {
    if (dto.username !== undefined) {
      const username = dto.username.trim();
      if (!isValidUsername(username)) {
        throw new AppError(ErrorCode.USERNAME_INVALID, HttpStatus.BAD_REQUEST);
      }
      if (!(await this.isUsernameFree(username, user.id))) {
        throw new AppError(ErrorCode.USERNAME_TAKEN, HttpStatus.CONFLICT);
      }
      user.username = username;
    }
    if (dto.displayName !== undefined) {
      user.displayName = this.optionalText(
        dto.displayName,
        DISPLAY_NAME_MAX,
        ErrorCode.DISPLAY_NAME_INVALID,
      );
    }
    if (dto.city !== undefined) {
      user.city = this.optionalText(dto.city, CITY_MAX, ErrorCode.CITY_INVALID);
    }
    if (dto.bio !== undefined) {
      user.bio = this.optionalText(dto.bio, BIO_MAX, ErrorCode.BIO_INVALID);
    }
    if (dto.contactVisible !== undefined) {
      user.contactVisible = Boolean(dto.contactVisible);
    }
    return this.users.save(user);
  }

  async savePhoto(user: User, file?: PhotoFile): Promise<User> {
    if (!file?.buffer?.length) {
      throw new AppError(ErrorCode.PHOTO_REQUIRED, HttpStatus.BAD_REQUEST);
    }
    if (file.size > PHOTO_MAX_BYTES) {
      throw new AppError(ErrorCode.PHOTO_TOO_LARGE, HttpStatus.BAD_REQUEST);
    }
    const ext =
      PHOTO_MIME_EXT[file.mimetype as keyof typeof PHOTO_MIME_EXT];
    if (!ext) {
      throw new AppError(ErrorCode.PHOTO_INVALID, HttpStatus.BAD_REQUEST);
    }
    user.photoPath = await this.photos.save(user.id, file.buffer, ext);
    return this.users.save(user);
  }

  /** Soft-delete: keep row for recovery; anonymize public profile. */
  async softDelete(user: User): Promise<{
    ok: true;
    status: 'INACTIVE';
    role: 'USER' | 'ADVERTISER';
    unpublishedPosts: boolean;
  }> {
    const role = user.isAdvertiser ? 'ADVERTISER' : 'USER';
    const prefix = user.isAdvertiser ? 'delete_advertiser_' : 'delete_user_';

    await this.photos.remove(user.photoPath);

    user.previousUsername = user.username;
    user.username = await this.uniqueDeletedUsername(prefix);
    user.displayName = null;
    user.city = null;
    user.bio = null;
    user.photoPath = null;
    user.contactVisible = false;
    user.status = 'INACTIVE';
    user.deletedAt = new Date();
    user.tokenVersion += 1;
    await this.users.save(user);

    return {
      ok: true,
      status: 'INACTIVE',
      role,
      unpublishedPosts: user.isAdvertiser,
    };
  }

  async restore(
    userId: string,
    opts: { username?: string } = {},
  ): Promise<User> {
    const user = await this.findById(userId);
    if (!user || user.status !== 'INACTIVE') {
      throw new AppError(ErrorCode.USER_NOT_FOUND, HttpStatus.NOT_FOUND);
    }

    const preferred =
      opts.username?.trim() ||
      user.previousUsername?.trim() ||
      undefined;

    if (preferred) {
      if (!(await this.isUsernameFree(preferred, user.id))) {
        throw new AppError(ErrorCode.USERNAME_TAKEN, HttpStatus.CONFLICT);
      }
      user.username = preferred;
    } else {
      user.username = await this.uniqueDeletedUsername('restored_user_');
    }

    user.status = 'ACTIVE';
    user.deletedAt = null;
    user.previousUsername = null;
    user.tokenVersion += 1;
    return this.users.save(user);
  }

  async isUsernameFree(username: string, exceptUserId?: string) {
    const existing = await this.findByUsername(username);
    if (!existing) return true;
    if (exceptUserId && existing.id === exceptUserId) return true;
    return false;
  }

  toPublic(user: User) {
    return {
      id: user.id,
      username: user.username,
      phone: user.phone,
      displayName: user.displayName ?? null,
      city: user.city ?? null,
      bio: user.bio ?? null,
      photoUrl: user.photoPath ? `/uploads/${user.photoPath}` : null,
      isAdvertiser: Boolean(user.isAdvertiser),
      contactVisible: user.contactVisible !== false,
      status: user.status,
    };
  }

  /**
   * Deal contact card for another user (auth required at controller).
   * Hides phone when contactVisible is false or account inactive.
   */
  toDealContact(target: User) {
    const visible =
      target.status === 'ACTIVE' && target.contactVisible !== false;
    const name = target.displayName?.trim() || target.username;
    if (!visible || !target.phone?.trim()) {
      return {
        available: false as const,
        userId: target.id,
        message: getErrorMessage(ErrorCode.DEAL_CONTACT_UNAVAILABLE),
        labels: dealLabels(),
      };
    }
    const phone = target.phone.trim();
    return {
      available: true as const,
      userId: target.id,
      name,
      username: target.username,
      city: target.city ?? null,
      phone,
      whatsappUrl: whatsappUrl(phone),
      photoUrl: target.photoPath ? `/uploads/${target.photoPath}` : null,
      labels: dealLabels(),
    };
  }

  private async uniqueDeletedUsername(prefix: string): Promise<string> {
    for (let i = 0; i < 20; i += 1) {
      const n = Math.floor(100000 + Math.random() * 900000);
      const candidate = `${prefix}${n}`;
      if (!(await this.findByUsername(candidate))) {
        return candidate;
      }
    }
    return `${prefix}${Date.now()}`;
  }

  private optionalText(
    value: string,
    max: number,
    code: ErrorCode,
  ): string | null {
    const text = value.trim();
    if (!text) {
      return null;
    }
    if (text.length > max) {
      throw new AppError(code, HttpStatus.BAD_REQUEST);
    }
    return text;
  }
}

function whatsappUrl(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return `https://wa.me/${digits}`;
}

function dealLabels() {
  return {
    deal: { en: 'Deal', ar: 'تواصل' },
    name: { en: 'Name', ar: 'الاسم' },
    city: { en: 'City', ar: 'المدينة' },
    whatsapp: { en: 'WhatsApp', ar: 'واتساب' },
    messageWhatsApp: { en: 'Message on WhatsApp', ar: 'راسل عبر واتساب' },
    copyNumber: { en: 'Copy Number', ar: 'نسخ الرقم' },
    loginRequired: getErrorMessage(ErrorCode.DEAL_LOGIN_REQUIRED),
    signupPrompt: {
      en: 'Please create an account to contact the property owner.',
      ar: 'يرجى إنشاء حساب للتواصل مع صاحب العقار.',
    },
  };
}
