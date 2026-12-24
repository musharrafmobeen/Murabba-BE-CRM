import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { ErrorCode } from '../common/errors.js';
import { ShareService } from './share.service.js';

describe('ShareService', () => {
  const posts = {
    findOne: vi.fn(),
    increment: vi.fn(async () => undefined),
  };
  const media = { findOne: vi.fn() };
  const shares = {
    count: vi.fn(async () => 0),
    create: vi.fn((row) => row),
    save: vi.fn(async (row) => row),
  };
  const config = {
    get: vi.fn((key: string) => {
      if (key === 'SHARE_BASE_URL') return 'https://app.example.com/';
      if (key === 'CONTENT_PUBLIC_URL') return 'https://api.example.com';
      if (key === 'HTTP_PORT') return 3001;
      return undefined;
    }),
  };

  const service = new ShareService(
    posts as never,
    media as never,
    shares as never,
    config as unknown as ConfigService,
  );

  const published = {
    id: 'v1',
    status: 'PUBLISHED',
    advertiserId: 'adv-1',
    description: 'Bright apartment <near> park',
    propertyType: 'Apartment',
    city: 'Riyadh',
    coverMediaId: 'm1',
    shareCount: 2,
    media: [
      {
        id: 'm1',
        path: 'posts/cover.jpg',
        sortOrder: 0,
      },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    shares.count.mockResolvedValue(0);
    posts.findOne.mockResolvedValue({ ...published, media: [...published.media] });
  });

  it('rejects unpublished videos', async () => {
    posts.findOne.mockResolvedValue({ ...published, status: 'DRAFT' });
    await expect(service.payload('v1')).rejects.toMatchObject({
      response: { error: ErrorCode.POST_NOT_FOUND },
    });
  });

  it('returns a unique share link and preview metadata', async () => {
    const body = await service.payload('v1');
    expect(body).toMatchObject({
      shareable: true,
      videoId: 'v1',
      sharePath: '/video/v1',
      shareUrl: 'https://app.example.com/video/v1',
      shareCount: 2,
      preview: {
        title: 'Bright apartment <near> park',
        thumbnailUrl: '/uploads/posts/cover.jpg',
        imageUrl: 'https://api.example.com/uploads/posts/cover.jpg',
        siteName: 'Metr',
      },
    });
    expect(body.labels.share).toEqual({ en: 'Share', ar: 'مشاركة' });
    expect(shares.save).not.toHaveBeenCalled();
  });

  it('records a guest share and increments the count', async () => {
    const body = await service.record('v1', { deviceId: 'device-01' });
    expect(shares.save).toHaveBeenCalledWith(
      expect.objectContaining({
        videoId: 'v1',
        advertiserId: 'adv-1',
        viewerId: null,
        deviceId: 'device-01',
      }),
    );
    expect(posts.increment).toHaveBeenCalledWith({ id: 'v1' }, 'shareCount', 1);
    expect(body.shareCount).toBe(3);
    expect(body.recorded).toBe(true);
  });

  it('skips counting when the viewer is rate limited', async () => {
    shares.count.mockResolvedValue(60);
    const body = await service.record('v1', {
      user: { id: 'u1' } as never,
    });
    expect(shares.save).not.toHaveBeenCalled();
    expect(posts.increment).not.toHaveBeenCalled();
    expect(body.recorded).toBe(false);
    expect(body.shareCount).toBe(2);
  });

  it('rejects an invalid guest device id', async () => {
    await expect(
      service.record('v1', { deviceId: 'bad' }),
    ).rejects.toMatchObject({
      response: { error: ErrorCode.SHARE_DEVICE_INVALID },
    });
  });

  it('renders escaped Open Graph tags on the web fallback page', async () => {
    const html = await service.pageHtml('v1');
    expect(html).toContain('og:title');
    expect(html).toContain('Bright apartment &lt;near&gt; park');
    expect(html).toContain('https://app.example.com/video/v1');
    expect(html).toContain(
      'https://api.example.com/uploads/posts/cover.jpg',
    );
    expect(html).not.toContain('<near>');
  });
});
