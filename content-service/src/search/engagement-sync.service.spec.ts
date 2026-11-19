import { describe, expect, it, vi, beforeEach } from 'vitest';
import { EngagementSyncService } from './engagement-sync.service.js';

describe('EngagementSyncService', () => {
  const scylla = {
    enabled: vi.fn(() => true),
    upsertLike: vi.fn(async () => undefined),
    removeLike: vi.fn(async () => undefined),
    setPostLikeCount: vi.fn(async () => undefined),
    upsertComment: vi.fn(async () => undefined),
    softDeleteComment: vi.fn(async () => undefined),
    setPostCommentCount: vi.fn(async () => undefined),
    upsertCommentReaction: vi.fn(async () => undefined),
    removeCommentReaction: vi.fn(async () => undefined),
    upsertReport: vi.fn(async () => undefined),
  };

  let service: EngagementSyncService;

  beforeEach(() => {
    vi.clearAllMocks();
    scylla.enabled.mockReturnValue(true);
    service = new EngagementSyncService(scylla as never);
  });

  it('no-ops when Scylla disabled', async () => {
    scylla.enabled.mockReturnValue(false);
    await service.syncLike({
      videoId: 'v1',
      userId: 'u1',
      likedAt: new Date(),
      likeCount: 1,
    });
    expect(scylla.upsertLike).not.toHaveBeenCalled();
  });

  it('dual-writes like + counter', async () => {
    await service.syncLike({
      videoId: 'v1',
      userId: 'u1',
      likedAt: new Date('2026-01-01'),
      likeCount: 3,
    });
    expect(scylla.upsertLike).toHaveBeenCalled();
    expect(scylla.setPostLikeCount).toHaveBeenCalledWith('v1', 3);
  });

  it('dual-writes comment + counter', async () => {
    await service.syncComment({
      id: 'c1',
      videoId: 'v1',
      userId: 'u1',
      parentId: null,
      body: 'hi',
      status: 'ACTIVE',
      createdAt: new Date(),
      commentCount: 2,
    });
    expect(scylla.upsertComment).toHaveBeenCalled();
    expect(scylla.setPostCommentCount).toHaveBeenCalledWith('v1', 2);
  });

  it('dual-writes reports', async () => {
    await service.syncReport({
      id: 'r1',
      videoId: 'v1',
      reporterId: 'u1',
      category: 'SPAM_MISLEADING',
      message: null,
      status: 'OPEN',
      createdAt: new Date(),
    });
    expect(scylla.upsertReport).toHaveBeenCalled();
  });
});
