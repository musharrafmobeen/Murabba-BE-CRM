import { describe, expect, it } from 'vitest';
import { ErrorCode } from '../common/errors.js';
import { CaptchaService } from './captcha.service.js';

describe('CaptchaService', () => {
  const config = {
    get: (key: string) => (key === 'CAPTCHA_SECRET' ? 'test-captcha' : ''),
  };
  const service = new CaptchaService(config as never);

  it('issues a signed challenge that verifies with the correct answer', () => {
    const issued = service.issue();
    expect(issued.captchaId).toContain('.');
    expect(issued.question.en).toMatch(/What is \d+ \+ \d+\?/);

    const match = issued.question.en.match(/What is (\d+) \+ (\d+)\?/);
    expect(match).toBeTruthy();
    const answer = String(Number(match![1]) + Number(match![2]));
    expect(() => service.verify(issued.captchaId, answer)).not.toThrow();
  });

  it('rejects wrong answers', () => {
    const issued = service.issue();
    expect(() => service.verify(issued.captchaId, '999')).toThrow(
      expect.objectContaining({
        response: { error: ErrorCode.CAPTCHA_INVALID, message: expect.anything() },
      }),
    );
  });

  it('requires captcha fields', () => {
    expect(() => service.verify(undefined, undefined)).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({ error: ErrorCode.CAPTCHA_REQUIRED }),
      }),
    );
  });
});
