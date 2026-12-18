import { createHmac, timingSafeEqual } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppError, ErrorCode } from '../common/errors.js';

const CAPTCHA_TTL_MS = 10 * 60 * 1000;

type CaptchaPayload = {
  a: number;
  b: number;
  exp: number;
};

/**
 * Lightweight guest captcha (math challenge + HMAC token).
 * No third-party dependency; FE shows question and posts answer with captchaId.
 */
@Injectable()
export class CaptchaService {
  constructor(private readonly config: ConfigService) {}

  issue() {
    const a = 1 + Math.floor(Math.random() * 9);
    const b = 1 + Math.floor(Math.random() * 9);
    const exp = Date.now() + CAPTCHA_TTL_MS;
    const captchaId = this.sign({ a, b, exp });
    return {
      captchaId,
      expiresAt: new Date(exp).toISOString(),
      question: {
        en: `What is ${a} + ${b}?`,
        ar: `كم يساوي ${a} + ${b}؟`,
      },
    };
  }

  /** Throws CAPTCHA_* errors when token/answer invalid. */
  verify(captchaId: string | undefined, answer: string | undefined) {
    if (!captchaId?.trim() || answer == null || !String(answer).trim()) {
      throw new AppError(ErrorCode.CAPTCHA_REQUIRED, HttpStatus.BAD_REQUEST);
    }
    const payload = this.verifySignature(captchaId.trim());
    if (Date.now() > payload.exp) {
      throw new AppError(ErrorCode.CAPTCHA_EXPIRED, HttpStatus.BAD_REQUEST);
    }
    const expected = String(payload.a + payload.b);
    const given = String(answer).trim();
    if (expected !== given) {
      throw new AppError(ErrorCode.CAPTCHA_INVALID, HttpStatus.BAD_REQUEST);
    }
  }

  private secret() {
    return (
      this.config.get<string>('CAPTCHA_SECRET')?.trim() ||
      this.config.get<string>('JWT_SECRET')?.trim() ||
      'metr-dev-captcha-secret'
    );
  }

  private sign(payload: CaptchaPayload): string {
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = createHmac('sha256', this.secret())
      .update(body)
      .digest('base64url');
    return `${body}.${sig}`;
  }

  private verifySignature(token: string): CaptchaPayload {
    const [body, sig] = token.split('.');
    if (!body || !sig) {
      throw new AppError(ErrorCode.CAPTCHA_INVALID, HttpStatus.BAD_REQUEST);
    }
    const expected = createHmac('sha256', this.secret())
      .update(body)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new AppError(ErrorCode.CAPTCHA_INVALID, HttpStatus.BAD_REQUEST);
    }
    try {
      const parsed = JSON.parse(
        Buffer.from(body, 'base64url').toString('utf8'),
      ) as CaptchaPayload;
      if (
        !Number.isFinite(parsed.a) ||
        !Number.isFinite(parsed.b) ||
        !Number.isFinite(parsed.exp)
      ) {
        throw new Error('bad payload');
      }
      return parsed;
    } catch {
      throw new AppError(ErrorCode.CAPTCHA_INVALID, HttpStatus.BAD_REQUEST);
    }
  }
}
