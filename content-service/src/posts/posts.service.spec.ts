import { describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '../auth/auth-user.entity.js';
import { AppError, ErrorCode } from '../common/errors.js';
import { PostsService, stubLicenseStatus } from './posts.service.js';

describe('stubLicenseStatus', () => {
  it('marks ending 0 invalid and 9 unavailable', () => {
    expect(stubLicenseStatus('512345350')).toBe('INVALID');
    expect(stubLicenseStatus('512345359')).toBe('NOT_AVAILABLE');
    expect(stubLicenseStatus('512345356')).toBe('VALID');
  });
});

describe('PostsService.publish', () => {
  it('blocks publish when license is not valid', async () => {
    const posts = {
      findOne: vi.fn(async () => ({
        id: 'p1',
        advertiserId: 'u1',
        status: 'DRAFT',
        goal: 'REACH',
        licenseStatus: 'INVALID',
        description: 'Nice apartment',
        propertyType: 'Apartment',
        adType: 'Sale',
        city: 'Riyadh',
        street: 'Al-Worood',
        areaSqm: '250',
        price: '900000',
        propertyUse: 'Residential',
        media: [{ id: 'm1' }],
        files: [],
      })),
      save: vi.fn(),
    };
    const tags = { listForPost: vi.fn(async (): Promise<unknown[]> => []), setPostTags: vi.fn() };
    const service = new PostsService(
      posts as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      tags as never,
    );

    await expect(
      service.publish(
        {
          id: 'u1',
          username: 'adv',
          isAdvertiser: true,
          tokenVersion: 0,
        } as AuthUser,
        'p1',
      ),
    ).rejects.toMatchObject({
      response: { error: ErrorCode.POST_LICENSE_INVALID },
    });
    expect(posts.save).not.toHaveBeenCalled();
  });

  it('rejects non-advertisers', async () => {
    const tags = { listForPost: vi.fn(async (): Promise<unknown[]> => []), setPostTags: vi.fn() };
    const service = new PostsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      tags as never,
    );
    await expect(
      service.create({
        id: 'u1',
        username: 'u',
        isAdvertiser: false,
        tokenVersion: 0,
      } as AuthUser),
    ).rejects.toBeInstanceOf(AppError);
  });
});
