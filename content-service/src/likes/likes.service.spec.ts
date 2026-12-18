import { describe, expect, it, vi, beforeEach } from 'vitest';
import { ErrorCode } from '../common/errors.js';
import { LikesService } from './likes.service.js';

describe('LikesService', () => {
  const likes = {
    findOne: vi.fn(),
    find: vi.fn(),
    findAndCount: vi.fn(),
    create: vi.fn((x) => x),
    save: vi.fn(async (x) => ({ ...x, id: 'like1', createdAt: new Date() })),
    delete: vi.fn(async () => undefined),
    count: vi.fn(async () => 0),
    createQueryBuilder: vi.fn(),
  };
  const posts = {
    findOne: vi.fn(),
  };
  const store = {
    getByIds: vi.fn(async (): Promise<unknown[]> => []),
  };
  const engagement = {
    syncLike: vi.fn(async () => undefined),
    syncUnlike: vi.fn(async () => undefined),
  };

  let service: LikesService;

  beforeEach(() => {
    vi.clearAllMocks();
    posts.findOne.mockResolvedValue({ id: 'v1', status: 'PUBLISHED' });
    likes.count.mockResolvedValue(0);
    likes.findOne.mockResolvedValue(null);
    service = new LikesService(
      likes as never,
      posts as never,
      store as never,
      engagement as never,
    );
  });

  it('likes a video idempotently', async () => {
    likes.count
      .mockResolvedValueOnce(0) // rate limit
      .mockResolvedValueOnce(1) // sync count
      .mockResolvedValueOnce(1); // status count
    likes.findOne
      .mockResolvedValueOnce(null) // existing?
      .mockResolvedValueOnce({ id: 'like1', videoId: 'v1', userId: 'u1' }); // status
    const result = await service.like({ id: 'u1' } as never, 'v1');
    expect(result).toEqual({ videoId: 'v1', liked: true, likeCount: 1 });
    expect(likes.save).toHaveBeenCalled();
    expect(engagement.syncLike).toHaveBeenCalled();

    likes.findOne
      .mockResolvedValueOnce({ id: 'like1', videoId: 'v1', userId: 'u1' }) // existing
      .mockResolvedValueOnce({ id: 'like1', videoId: 'v1', userId: 'u1' }); // status
    likes.count.mockResolvedValueOnce(0).mockResolvedValueOnce(1);
    const again = await service.like({ id: 'u1' } as never, 'v1');
    expect(again.liked).toBe(true);
    expect(likes.save).toHaveBeenCalledTimes(1);
  });

  it('unlikes a video', async () => {
    likes.count
      .mockResolvedValueOnce(0) // rate
      .mockResolvedValueOnce(0) // sync
      .mockResolvedValueOnce(0); // status
    likes.findOne.mockResolvedValueOnce(null); // status liked?
    const result = await service.unlike({ id: 'u1' } as never, 'v1');
    expect(likes.delete).toHaveBeenCalledWith({ videoId: 'v1', userId: 'u1' });
    expect(engagement.syncUnlike).toHaveBeenCalled();
    expect(result.liked).toBe(false);
  });

  it('toggles like off when already liked', async () => {
    likes.findOne
      .mockResolvedValueOnce({ id: 'like1', videoId: 'v1', userId: 'u1' }) // existing
      .mockResolvedValueOnce(null); // status after unlike
    likes.count
      .mockResolvedValueOnce(0) // rate
      .mockResolvedValueOnce(0) // sync
      .mockResolvedValueOnce(0); // status
    const result = await service.toggle({ id: 'u1' } as never, 'v1');
    expect(likes.delete).toHaveBeenCalled();
    expect(engagement.syncUnlike).toHaveBeenCalled();
    expect(result.liked).toBe(false);
  });

  it('lists liked videos for profile', async () => {
    likes.findAndCount.mockResolvedValue([
      [{ videoId: 'v1', userId: 'u1', createdAt: new Date('2026-01-01') }],
      1,
    ]);
    store.getByIds.mockResolvedValue([
      {
        videoId: 'v1',
        postId: 'v1',
        title: 'Villa',
        thumbnailUrl: null,
        cityId: 'c1',
        cityNameEn: 'Riyadh',
        cityNameAr: 'الرياض',
        district: null,
        price: 1,
        propertyType: 'villa',
        advertiserId: 'a1',
        advertiserUsername: 'adv',
        description: null,
        media: [],
        publishedAt: '2026-01-01T00:00:00.000Z',
        status: 'PUBLISHED',
      },
    ]);
    const result = await service.listMine({ id: 'u1' } as never);
    expect(result.total).toBe(1);
    expect(result.items[0]).toMatchObject({
      videoId: 'v1',
      liked: true,
      title: 'Villa',
    });
  });

  it('404 when video not published', async () => {
    posts.findOne.mockResolvedValue(null);
    await expect(
      service.like({ id: 'u1' } as never, 'missing'),
    ).rejects.toMatchObject({
      response: { error: ErrorCode.POST_NOT_FOUND },
    });
  });
});
