import { HttpStatus } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import {
  found,
  latestActive,
  rethrowConflict,
  saveExclusiveActive,
} from './cms.js';
import messages from './error-messages.json' with { type: 'json' };
import { AppError, ErrorCode, getCopy, getErrorMessage } from './errors.js';
import {
  addMs,
  generateOtp,
  hashOtp,
  isValidPhone,
  normalizePhone,
  otpMatches,
  toJawalyNumber,
} from './utils.js';

describe('utils', () => {
  it('normalizes phones and strips + for 4Jawaly', () => {
    expect(normalizePhone('+966 512 34567')).toBe('+96651234567');
    expect(toJawalyNumber('+966 512 34567')).toBe('96651234567');
  });

  it('validates E.164 phones', () => {
    expect(isValidPhone('+96651234567')).toBe(true);
    expect(isValidPhone('051234567')).toBe(false);
  });

  it('generates 6-digit OTPs and verifies hashes', () => {
    const code = generateOtp();
    expect(code).toMatch(/^\d{6}$/);
    const hash = hashOtp(code, 's');
    expect(otpMatches(code, hash, 's')).toBe(true);
    expect(otpMatches(code, hash, 'other')).toBe(false);
    expect(otpMatches(code, 'short', 's')).toBe(false);
  });

  it('adds milliseconds to a date', () => {
    const from = new Date('2026-01-01T00:00:00.000Z');
    expect(addMs(1000, from).toISOString()).toBe('2026-01-01T00:00:01.000Z');
  });
});

describe('errors', () => {
  it('has a non-empty en/ar message for every error code', () => {
    for (const code of Object.values(ErrorCode)) {
      const msg = getErrorMessage(code);
      expect(msg?.en, code).toBeTruthy();
      expect(msg?.ar, code).toBeTruthy();
    }
  });

  it('has non-empty en/ar text for every copy key', () => {
    for (const key of Object.keys(messages) as (keyof typeof messages)[]) {
      expect(getCopy(key).en, key).toBeTruthy();
      expect(getCopy(key).ar, key).toBeTruthy();
    }
  });

  it('AppError carries code, localized message and extras', () => {
    const err = new AppError(ErrorCode.CONTENT_NOT_FOUND, HttpStatus.NOT_FOUND, {
      id: 'x',
    });
    expect(err.getStatus()).toBe(404);
    expect(err.getResponse()).toEqual({
      error: 'CONTENT_NOT_FOUND',
      message: getErrorMessage(ErrorCode.CONTENT_NOT_FOUND),
      id: 'x',
    });
  });
});

describe('cms helpers', () => {
  it('found returns the row or throws 404', () => {
    expect(found({ id: 1 })).toEqual({ id: 1 });
    expect(() => found(null)).toThrow(AppError);
  });

  it('latestActive prefers the active row, else the latest row', async () => {
    const repo = {
      findOne: vi
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 'latest', isActive: false }),
    };
    await expect(latestActive(repo as never)).resolves.toEqual({
      id: 'latest',
      isActive: false,
    });
    expect(repo.findOne).toHaveBeenCalledTimes(2);

    repo.findOne.mockReset().mockResolvedValueOnce({ id: 'a', isActive: true });
    await expect(latestActive(repo as never)).resolves.toMatchObject({
      id: 'a',
    });
    expect(repo.findOne).toHaveBeenCalledTimes(1);
  });

  it('saveExclusiveActive deactivates others only when row is active', async () => {
    const execute = vi.fn();
    const qb = {
      update: vi.fn(() => qb),
      set: vi.fn(() => qb),
      execute,
    };
    const repo = {
      createQueryBuilder: vi.fn(() => qb),
      save: vi.fn(async (r: unknown) => r),
    };
    await saveExclusiveActive(repo as never, { isActive: true });
    expect(qb.set).toHaveBeenCalledWith({ isActive: false });
    expect(execute).toHaveBeenCalledTimes(1);

    await saveExclusiveActive(repo as never, { isActive: false });
    expect(execute).toHaveBeenCalledTimes(1);
    expect(repo.save).toHaveBeenCalledTimes(2);
  });

  it('rethrowConflict maps unique violations to 409 and rethrows others', () => {
    const unique = new QueryFailedError('q', [], { code: '23505' } as never);
    expect(() => rethrowConflict(unique)).toThrow(
      expect.objectContaining({ status: HttpStatus.CONFLICT }),
    );
    const other = new Error('boom');
    expect(() => rethrowConflict(other)).toThrow(other);
  });
});
