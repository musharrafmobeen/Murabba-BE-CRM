import { describe, expect, it, vi, beforeEach } from 'vitest';
import { ErrorCode } from '../common/errors.js';
import { CommentsService } from './comments.service.js';
import { containsProfanity, sanitizeCommentBody } from './profanity.js';

describe('profanity helpers', () => {
  it('sanitizes tags', () => {
    expect(sanitizeCommentBody('  <b>hi</b> there  ')).toBe('hi there');
  });

  it('detects blocked words', () => {
    expect(containsProfanity('what the fuck')).toBe(true);
    expect(containsProfanity('nice villa')).toBe(false);
  });
});

describe('CommentsService', () => {
  const comments = {
    findAndCount: vi.fn(),
    find: vi.fn(),
    findOne: vi.fn(),
    create: vi.fn((x) => x),
    save: vi.fn(async (x) => ({
      ...x,
      id: x.id ?? 'c1',
      createdAt: x.createdAt ?? new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: x.updatedAt ?? new Date('2026-01-01T00:00:00.000Z'),
    })),
    count: vi.fn(async () => 0),
    createQueryBuilder: vi.fn(),
  };

  const reactions = {
    find: vi.fn(async (): Promise<unknown[]> => []),
    findOne: vi.fn(),
    create: vi.fn((x) => x),
    save: vi.fn(async (x) => x),
    delete: vi.fn(async () => undefined),
  };

  const posts = {
    findOne: vi.fn(),
  };

  const users = {
    find: vi.fn(async () => [
      {
        id: 'u1',
        username: 'alice',
        displayName: 'Alice',
        photoPath: null,
        status: 'ACTIVE',
        isAdvertiser: false,
      },
    ]),
  };
  const engagement = {
    syncComment: vi.fn(async () => undefined),
    syncCommentDeleted: vi.fn(async () => undefined),
    syncReaction: vi.fn(async () => undefined),
    syncReactionCleared: vi.fn(async () => undefined),
  };

  let service: CommentsService;

  beforeEach(() => {
    vi.clearAllMocks();
    posts.findOne.mockResolvedValue({ id: 'v1', status: 'PUBLISHED' });
    comments.count.mockResolvedValue(0);
    comments.createQueryBuilder.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      getRawMany: vi.fn(async (): Promise<unknown[]> => []),
    });
    service = new CommentsService(
      comments as never,
      reactions as never,
      posts as never,
      users as never,
      engagement as never,
    );
  });

  it('lists comments for a published video', async () => {
    comments.findAndCount.mockResolvedValue([
      [
        {
          id: 'c1',
          videoId: 'v1',
          userId: 'u1',
          parentId: null,
          body: 'Great listing',
          status: 'ACTIVE',
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          deletedAt: null,
        },
      ],
      1,
    ]);
    comments.find.mockResolvedValue([]);

    const result = await service.list('v1', { viewerId: 'u1' });
    expect(result.total).toBe(1);
    expect(result.items[0].body).toBe('Great listing');
    expect(result.items[0].author.username).toBe('alice');
    expect(result.items[0].replies).toEqual([]);
  });

  it('creates a top-level comment', async () => {
    const user = { id: 'u1' } as never;
    const created = await service.create(user, 'v1', { body: 'Nice place' });
    expect(created.body).toBe('Nice place');
    expect(comments.save).toHaveBeenCalled();
    expect(engagement.syncComment).toHaveBeenCalled();
  });

  it('rejects empty comments', async () => {
    await expect(
      service.create({ id: 'u1' } as never, 'v1', { body: '   ' }),
    ).rejects.toMatchObject({
      response: { error: ErrorCode.COMMENT_EMPTY },
    });
  });

  it('rejects profanity', async () => {
    await expect(
      service.create({ id: 'u1' } as never, 'v1', { body: 'this is shit' }),
    ).rejects.toMatchObject({
      response: { error: ErrorCode.COMMENT_PROFANITY },
    });
  });

  it('rejects reply to a reply (depth > 1)', async () => {
    comments.findOne.mockResolvedValueOnce({
      id: 'c-reply',
      videoId: 'v1',
      parentId: 'c-root',
      status: 'ACTIVE',
      deletedAt: null,
    });
    await expect(
      service.create({ id: 'u1' } as never, 'v1', {
        body: 'nested',
        parentId: 'c-reply',
      }),
    ).rejects.toMatchObject({
      response: { error: ErrorCode.COMMENT_REPLY_DEPTH },
    });
  });

  it('soft-deletes own comment', async () => {
    comments.findOne.mockResolvedValue({
      id: 'c1',
      videoId: 'v1',
      userId: 'u1',
      parentId: null,
      status: 'ACTIVE',
      deletedAt: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    await expect(
      service.remove({ id: 'u1' } as never, 'v1', 'c1'),
    ).resolves.toEqual({ ok: true, id: 'c1' });
    expect(comments.save).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'DELETED' }),
    );
    expect(engagement.syncCommentDeleted).toHaveBeenCalled();
  });

  it('forbids deleting someone else comment', async () => {
    comments.findOne.mockResolvedValue({
      id: 'c1',
      videoId: 'v1',
      userId: 'other',
      status: 'ACTIVE',
      deletedAt: null,
    });
    await expect(
      service.remove({ id: 'u1' } as never, 'v1', 'c1'),
    ).rejects.toMatchObject({
      response: { error: ErrorCode.COMMENT_FORBIDDEN },
    });
  });

  it('sets and clears reactions', async () => {
    comments.findOne.mockResolvedValue({
      id: 'c1',
      videoId: 'v1',
      userId: 'u1',
      parentId: null,
      body: 'hi',
      status: 'ACTIVE',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      deletedAt: null,
    });
    reactions.findOne.mockResolvedValue(null);
    reactions.find.mockResolvedValue([
      { commentId: 'c1', userId: 'u1', type: 'LIKE' },
    ]);

    const set = await service.setReaction({ id: 'u1' } as never, 'v1', 'c1', {
      type: 'LIKE',
    });
    expect(set.myReaction).toBe('LIKE');
    expect(set.reactionCounts.LIKE).toBe(1);

    reactions.find.mockResolvedValue([]);
    const cleared = await service.clearReaction(
      { id: 'u1' } as never,
      'v1',
      'c1',
    );
    expect(cleared.myReaction).toBeNull();
    expect(reactions.delete).toHaveBeenCalledWith({
      commentId: 'c1',
      userId: 'u1',
    });
  });

  it('404 when video is not published', async () => {
    posts.findOne.mockResolvedValue(null);
    await expect(service.list('missing')).rejects.toMatchObject({
      response: { error: ErrorCode.POST_NOT_FOUND },
    });
  });
});
