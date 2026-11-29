import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, QueryFailedError, Repository } from 'typeorm';
import {
  OTP_LOCKOUT_MS,
  OTP_MAX_ATTEMPTS,
  OTP_MAX_RESENDS,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
} from '../common/constants.js';
import { AppError, ErrorCode } from '../common/errors.js';
import {
  addMs,
  generateOtp,
  generateUsername,
  hashOtp,
  isValidUsername,
  normalizePhone,
  otpMatches,
} from '../common/utils.js';
import { User } from '../users/user.entity.js';
import type { PhotoFile, UpdateProfileDto } from '../users/profile.dto.js';
import { UsersService } from '../users/users.service.js';
import { ContentPostsClient } from '../content/content-posts.client.js';
import { FollowsService } from '../follows/follows.service.js';
import { accountManagementCatalog } from './account-management.copy.js';
import { LoginDto, SignupDto } from './auth.dto.js';
import { OtpSession } from './otp-session.entity.js';
import { OTP_SENDER, type OtpSender } from './otp.sender.js';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(OtpSession)
    private readonly sessions: Repository<OtpSession>,
    private readonly users: UsersService,
    private readonly follows: FollowsService,
    private readonly contentPosts: ContentPostsClient,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    @Inject(OTP_SENDER) private readonly sender: OtpSender,
  ) {}

  async signup(dto: SignupDto) {
    if (!dto.acceptedTerms) {
      throw new AppError(ErrorCode.TERMS_REQUIRED, HttpStatus.BAD_REQUEST);
    }

    const phone = normalizePhone(dto.phone);
    const existing = await this.users.findByPhone(phone);
    if (existing) {
      // Soft-deleted phones stay reserved until admin restore.
      throw new AppError(
        ErrorCode.PHONE_ALREADY_REGISTERED,
        HttpStatus.CONFLICT,
      );
    }

    await this.assertPhoneNotLocked(phone);
    const username = await this.resolveUsername(dto.username);
    return this.startSession('signup', phone, username);
  }

  async login(dto: LoginDto) {
    const phone = normalizePhone(dto.phone);
    const user = await this.users.findByPhone(phone);
    if (!user) {
      throw new AppError(ErrorCode.PHONE_NOT_REGISTERED, HttpStatus.NOT_FOUND);
    }

    // Known phone: always return isActive so the client can branch without guessing.
    if (!this.users.isActive(user)) {
      return {
        isActive: false as const,
        recoverable: true as const,
      };
    }

    await this.assertPhoneNotLocked(phone);
    const session = await this.startSession('login', phone);
    return {
      isActive: true as const,
      ...session,
    };
  }

  async resend(sessionId: string) {
    const session = await this.requireSession(sessionId);
    this.assertActive(session);
    this.clearExpiredLock(session);
    this.assertNotLocked(session);

    const cooldownUntil = addMs(OTP_RESEND_COOLDOWN_MS, session.lastSentAt);
    if (cooldownUntil > new Date()) {
      throw new AppError(
        ErrorCode.OTP_RESEND_COOLDOWN,
        HttpStatus.TOO_MANY_REQUESTS,
        { resendAvailableAt: cooldownUntil.toISOString() },
      );
    }

    if (session.resendCount >= OTP_MAX_RESENDS) {
      throw new AppError(ErrorCode.OTP_RESEND_LIMIT, HttpStatus.TOO_MANY_REQUESTS);
    }

    session.resendCount += 1;
    return this.issueCode(session);
  }

  async verify(sessionId: string, code: string) {
    const session = await this.requireSession(sessionId);
    this.assertActive(session);
    this.clearExpiredLock(session);
    this.assertNotLocked(session);

    if (session.expiresAt <= new Date()) {
      throw new AppError(ErrorCode.OTP_EXPIRED, HttpStatus.BAD_REQUEST);
    }

    if (!otpMatches(code, session.codeHash, this.otpSecret())) {
      session.attemptCount += 1;
      if (session.attemptCount >= OTP_MAX_ATTEMPTS) {
        session.lockedUntil = addMs(OTP_LOCKOUT_MS);
      }
      await this.sessions.save(session);

      if (session.lockedUntil) {
        this.throwLocked(session.lockedUntil);
      }

      throw new AppError(ErrorCode.OTP_INVALID, HttpStatus.BAD_REQUEST, {
        attemptsRemaining: OTP_MAX_ATTEMPTS - session.attemptCount,
      });
    }

    session.consumedAt = new Date();
    await this.sessions.save(session);

    if (session.purpose === 'change_phone') {
      const user = await this.completeChangePhone(session);
      return {
        ok: true as const,
        phoneChanged: true as const,
        user: this.users.toPublic(user),
      };
    }

    const user =
      session.purpose === 'signup'
        ? await this.createUser(session)
        : await this.completeLogin(session.phone);

    return this.authResponse(user);
  }

  /** Settings → Account Management options + delete confirmation copy. */
  accountManagement(user: User) {
    return accountManagementCatalog({
      isAdvertiser: Boolean(user.isAdvertiser),
      phone: user.phone,
    });
  }

  /** Start OTP to new mobile number (logged-in only). */
  async startChangePhone(user: User, rawPhone: string) {
    if (!this.users.isActive(user)) {
      throw new AppError(ErrorCode.ACCOUNT_INACTIVE, HttpStatus.FORBIDDEN, {
        isActive: false,
        recoverable: true,
      });
    }

    const phone = normalizePhone(rawPhone);
    if (phone === normalizePhone(user.phone)) {
      throw new AppError(ErrorCode.PHONE_UNCHANGED, HttpStatus.BAD_REQUEST);
    }

    const taken = await this.users.findByPhone(phone);
    if (taken && taken.id !== user.id) {
      throw new AppError(
        ErrorCode.PHONE_ALREADY_REGISTERED,
        HttpStatus.CONFLICT,
      );
    }

    await this.assertPhoneNotLocked(phone);
    // username column carries owner userId for change_phone sessions.
    return this.startSession('change_phone', phone, user.id);
  }

  async me(user: User) {
    const stats = await this.follows.stats(user);
    return { ...this.users.toPublic(user), ...stats };
  }

  async updateProfile(user: User, dto: UpdateProfileDto) {
    const saved = await this.users.updateProfile(user, dto);
    return this.users.toPublic(saved);
  }

  async uploadPhoto(user: User, file?: PhotoFile) {
    const saved = await this.users.savePhoto(user, file);
    return this.users.toPublic(saved);
  }

  async logout(user: User) {
    await this.users.bumpTokenVersion(user);
    return { ok: true };
  }

  async deleteAccount(user: User) {
    const catalog = this.accountManagement(user);
    if (!this.users.isActive(user)) {
      return {
        ok: true,
        status: 'INACTIVE' as const,
        role: user.isAdvertiser
          ? ('ADVERTISER' as const)
          : ('USER' as const),
        unpublishedPosts: false,
        message: catalog.deleteSuccess,
      };
    }

    await this.sessions.delete({ phone: user.phone });
    await this.follows.removeAllForUser(user.id);
    const result = await this.users.softDelete(user);
    if (user.isAdvertiser) {
      await this.contentPosts.deactivateAdvertiserPosts(user.id);
    }
    return {
      ...result,
      message: catalog.deleteSuccess,
    };
  }

  private async startSession(
    purpose: OtpSession['purpose'],
    phone: string,
    username?: string,
  ) {
    const session = this.sessions.create({
      purpose,
      phone,
      username: username ?? null,
      attemptCount: 0,
      resendCount: 0,
      lockedUntil: null,
      consumedAt: null,
    });
    return this.issueCode(session);
  }

  private async issueCode(session: OtpSession) {
    const code = generateOtp();
    session.codeHash = hashOtp(code, this.otpSecret());
    session.expiresAt = addMs(OTP_TTL_MS);
    session.lastSentAt = new Date();
    await this.sessions.save(session);
    await this.sender.send(session.phone, code);

    return {
      sessionId: session.id,
      expiresAt: session.expiresAt.toISOString(),
      resendAvailableAt: addMs(
        OTP_RESEND_COOLDOWN_MS,
        session.lastSentAt,
      ).toISOString(),
      attemptsRemaining: OTP_MAX_ATTEMPTS - session.attemptCount,
    };
  }

  private async resolveUsername(username?: string): Promise<string> {
    const value = username?.trim();
    if (!value) {
      return this.uniqueGeneratedUsername();
    }
    if (!isValidUsername(value)) {
      throw new AppError(ErrorCode.USERNAME_INVALID, HttpStatus.BAD_REQUEST);
    }
    if (await this.users.findByUsername(value)) {
      throw new AppError(ErrorCode.USERNAME_TAKEN, HttpStatus.CONFLICT);
    }
    return value;
  }

  private async uniqueGeneratedUsername(): Promise<string> {
    for (let i = 0; i < 10; i += 1) {
      const candidate = generateUsername();
      if (!(await this.users.findByUsername(candidate))) {
        return candidate;
      }
    }
    return `${generateUsername()}${Date.now().toString().slice(-3)}`;
  }

  private async requireSession(id: string): Promise<OtpSession> {
    const session = await this.sessions.findOne({ where: { id } });
    if (!session) {
      throw new AppError(ErrorCode.SESSION_NOT_FOUND, HttpStatus.NOT_FOUND);
    }
    return session;
  }

  private assertActive(session: OtpSession) {
    if (session.consumedAt) {
      throw new AppError(ErrorCode.SESSION_NOT_FOUND, HttpStatus.NOT_FOUND);
    }
  }

  private async assertPhoneNotLocked(phone: string) {
    const locked = await this.sessions.findOne({
      where: { phone, lockedUntil: MoreThan(new Date()) },
    });
    if (locked?.lockedUntil) {
      this.throwLocked(locked.lockedUntil);
    }
  }

  private clearExpiredLock(session: OtpSession) {
    if (session.lockedUntil && session.lockedUntil <= new Date()) {
      session.lockedUntil = null;
      session.attemptCount = 0;
    }
  }

  private assertNotLocked(session: OtpSession) {
    if (session.lockedUntil && session.lockedUntil > new Date()) {
      this.throwLocked(session.lockedUntil);
    }
  }

  private throwLocked(lockedUntil: Date): never {
    throw new AppError(ErrorCode.OTP_LOCKED, HttpStatus.TOO_MANY_REQUESTS, {
      lockedUntil: lockedUntil.toISOString(),
    });
  }

  private async createUser(session: OtpSession): Promise<User> {
    try {
      return await this.users.create(session.username as string, session.phone);
    } catch (error) {
      if (error instanceof QueryFailedError) {
        throw new AppError(
          ErrorCode.PHONE_ALREADY_REGISTERED,
          HttpStatus.CONFLICT,
        );
      }
      throw error;
    }
  }

  private async completeLogin(phone: string): Promise<User> {
    const user = await this.users.findByPhone(phone);
    if (!user) {
      throw new AppError(ErrorCode.PHONE_NOT_REGISTERED, HttpStatus.NOT_FOUND);
    }
    if (!this.users.isActive(user)) {
      throw new AppError(ErrorCode.ACCOUNT_INACTIVE, HttpStatus.FORBIDDEN, {
        isActive: false,
        recoverable: true,
      });
    }
    return this.users.markLogin(user);
  }

  private async completeChangePhone(session: OtpSession): Promise<User> {
    const userId = session.username?.trim();
    if (!userId) {
      throw new AppError(ErrorCode.SESSION_NOT_FOUND, HttpStatus.NOT_FOUND);
    }
    const user = await this.users.findById(userId);
    if (!user || !this.users.isActive(user)) {
      throw new AppError(ErrorCode.ACCOUNT_INACTIVE, HttpStatus.FORBIDDEN, {
        isActive: false,
        recoverable: true,
      });
    }

    const taken = await this.users.findByPhone(session.phone);
    if (taken && taken.id !== user.id) {
      throw new AppError(
        ErrorCode.PHONE_ALREADY_REGISTERED,
        HttpStatus.CONFLICT,
      );
    }

    const oldPhone = user.phone;
    const saved = await this.users.updatePhone(user, session.phone);
    if (oldPhone !== session.phone) {
      await this.sessions.delete({ phone: oldPhone });
    }
    return saved;
  }

  private async authResponse(user: User) {
    const accessToken = await this.jwt.signAsync({
      sub: user.id,
      tokenVersion: user.tokenVersion,
    });
    return {
      accessToken,
      isActive: this.users.isActive(user),
      user: this.users.toPublic(user),
    };
  }

  private otpSecret(): string {
    return this.config.getOrThrow<string>('JWT_SECRET');
  }
}
