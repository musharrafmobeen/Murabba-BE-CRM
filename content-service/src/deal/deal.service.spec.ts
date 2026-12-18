import { describe, expect, it, vi, beforeEach } from 'vitest';
import { ErrorCode } from '../common/errors.js';
import { DealService } from './deal.service.js';

describe('DealService', () => {
  const posts = { findOne: vi.fn() };
  const users = { findOne: vi.fn() };
  const clicks = {
    count: vi.fn(async () => 0),
    create: vi.fn((row) => row),
    save: vi.fn(async (row) => row),
  };

  const service = new DealService(
    posts as never,
    users as never,
    clicks as never,
  );

  const viewer = { id: 'viewer-1' } as never;

  beforeEach(() => {
    vi.clearAllMocks();
    clicks.count.mockResolvedValue(0);
  });

  it('rejects missing video', async () => {
    posts.findOne.mockResolvedValue(null);
    await expect(service.forVideo('v1', viewer)).rejects.toMatchObject({
      response: { error: ErrorCode.POST_NOT_FOUND },
    });
  });

  it('returns contact with WhatsApp link', async () => {
    posts.findOne.mockResolvedValue({
      id: 'v1',
      status: 'PUBLISHED',
      advertiserId: 'adv-1',
    });
    users.findOne.mockResolvedValue({
      id: 'adv-1',
      username: 'seller',
      displayName: 'Sara',
      city: 'Jeddah',
      phone: '+96651234567',
      photoPath: 'profiles/a.jpg',
      contactVisible: true,
      status: 'ACTIVE',
    });

    const body = await service.forVideo('v1', viewer);
    expect(body).toMatchObject({
      available: true,
      videoId: 'v1',
      name: 'Sara',
      city: 'Jeddah',
      phone: '+96651234567',
      whatsappUrl: 'https://wa.me/96651234567',
      photoUrl: '/uploads/profiles/a.jpg',
    });
    expect(clicks.save).toHaveBeenCalled();
  });

  it('hides contact when contactVisible is false', async () => {
    posts.findOne.mockResolvedValue({
      id: 'v1',
      status: 'PUBLISHED',
      advertiserId: 'adv-1',
    });
    users.findOne.mockResolvedValue({
      id: 'adv-1',
      username: 'seller',
      phone: '+96651234567',
      contactVisible: false,
      status: 'ACTIVE',
    });

    const body = await service.forVideo('v1', viewer);
    expect(body.available).toBe(false);
    expect(body).toMatchObject({
      message: { en: expect.stringMatching(/unavailable/i) },
    });
  });
});
