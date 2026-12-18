import { describe, expect, it, vi, beforeEach } from 'vitest';
import { ErrorCode } from '../common/errors.js';
import { ReportsService } from './reports.service.js';

describe('ReportsService', () => {
  const reports = {
    findOne: vi.fn(),
    create: vi.fn((x) => x),
    save: vi.fn(async (x) => ({
      ...x,
      id: 'r1',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    })),
    count: vi.fn(async () => 0),
    findAndCount: vi.fn(),
  };
  const posts = {
    findOne: vi.fn(),
    find: vi.fn(async (): Promise<unknown[]> => []),
  };
  const media = {
    find: vi.fn(async (): Promise<unknown[]> => []),
  };
  const engagement = {
    syncReport: vi.fn(async () => undefined),
  };

  let service: ReportsService;

  beforeEach(() => {
    vi.clearAllMocks();
    posts.findOne.mockResolvedValue({ id: 'v1', status: 'PUBLISHED' });
    posts.find.mockResolvedValue([]);
    media.find.mockResolvedValue([]);
    reports.count.mockResolvedValue(0);
    reports.findOne.mockResolvedValue(null);
    service = new ReportsService(
      reports as never,
      posts as never,
      media as never,
      engagement as never,
    );
  });

  it('returns localized categories', () => {
    const result = service.categories();
    expect(result.categories).toHaveLength(4);
    expect(result.categories[0]).toMatchObject({
      value: 'SPAM_MISLEADING',
      label: expect.objectContaining({ en: expect.any(String), ar: expect.any(String) }),
    });
  });

  it('creates a report and returns thanks message', async () => {
    const result = await service.create(
      { id: 'u1' } as never,
      'v1',
      { category: 'INAPPROPRIATE' },
      { ip: '1.2.3.4', userAgent: 'test' },
    );
    expect(result.ok).toBe(true);
    expect(result.status).toBe('PENDING');
    expect(result.message.en).toMatch(/community safe/i);
    expect(reports.save).toHaveBeenCalled();
    expect(engagement.syncReport).toHaveBeenCalled();
  });

  it('requires category', async () => {
    await expect(
      service.create({ id: 'u1' } as never, 'v1', {}),
    ).rejects.toMatchObject({
      response: { error: ErrorCode.REPORT_CATEGORY_REQUIRED },
    });
  });

  it('requires details for OTHER', async () => {
    await expect(
      service.create({ id: 'u1' } as never, 'v1', { category: 'OTHER' }),
    ).rejects.toMatchObject({
      response: { error: ErrorCode.REPORT_OTHER_DETAILS_REQUIRED },
    });
  });

  it('rejects duplicate reports', async () => {
    reports.findOne.mockResolvedValue({ id: 'existing' });
    await expect(
      service.create({ id: 'u1' } as never, 'v1', {
        category: 'FRAUD_SCAM',
      }),
    ).rejects.toMatchObject({
      response: { error: ErrorCode.REPORT_ALREADY_EXISTS },
    });
  });

  it('404 when video missing', async () => {
    posts.findOne.mockResolvedValue(null);
    await expect(
      service.create({ id: 'u1' } as never, 'missing', {
        category: 'SPAM_MISLEADING',
      }),
    ).rejects.toMatchObject({
      response: { error: ErrorCode.POST_NOT_FOUND },
    });
  });

  it('lists open reports for moderation', async () => {
    reports.findAndCount.mockResolvedValue([
      [
        {
          id: 'r1',
          videoId: 'v1',
          reporterId: 'u1',
          category: 'SPAM_MISLEADING',
          message: null,
          status: 'OPEN',
          ip: null,
          userAgent: null,
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
        },
      ],
      1,
    ]);
    const result = await service.listOpen();
    expect(result.total).toBe(1);
    expect(result.items[0].category).toBe('SPAM_MISLEADING');
  });

  it('listMine empty returns empty copy', async () => {
    reports.findAndCount.mockResolvedValue([[], 0]);
    const result = await service.listMine({ id: 'u1' } as never);
    expect(result.total).toBe(0);
    expect(result.empty?.en).toMatch(/haven’t reported/i);
  });

  it('listMine maps OPEN→PENDING and shows available video', async () => {
    reports.findAndCount.mockResolvedValue([
      [
        {
          id: 'r1',
          videoId: 'v1',
          reporterId: 'u1',
          category: 'INAPPROPRIATE',
          message: 'Looks misleading',
          status: 'OPEN',
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
        },
      ],
      1,
    ]);
    posts.find.mockResolvedValue([
      {
        id: 'v1',
        status: 'PUBLISHED',
        description: 'Nice villa for sale',
        propertyType: 'villa',
        coverMediaId: 'm1',
      },
    ]);
    media.find
      .mockResolvedValueOnce([{ id: 'm1', path: 'cover.jpg', postId: 'v1' }])
      .mockResolvedValueOnce([]);

    const result = await service.listMine({ id: 'u1' } as never);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].status).toBe('PENDING');
    expect(result.items[0].statusLabel.en).toBe('Pending');
    expect(result.items[0].videoAvailable).toBe(true);
    expect(result.items[0].video?.title).toMatch(/Nice villa/);
    expect(result.items[0].video?.thumbnailUrl).toBe('/uploads/cover.jpg');
    expect(result.items[0].unavailableMessage).toBeNull();
    expect(result.items[0].message).toBe('Looks misleading');
  });

  it('listMine marks removed video unavailable', async () => {
    reports.findAndCount.mockResolvedValue([
      [
        {
          id: 'r2',
          videoId: 'v2',
          reporterId: 'u1',
          category: 'FRAUD_SCAM',
          message: null,
          status: 'REVIEWED',
          createdAt: new Date('2026-01-02T00:00:00.000Z'),
        },
      ],
      1,
    ]);
    posts.find.mockResolvedValue([
      { id: 'v2', status: 'INACTIVE', description: 'Gone', coverMediaId: null },
    ]);

    const result = await service.listMine({ id: 'u1' } as never);
    expect(result.items[0].status).toBe('RESOLVED');
    expect(result.items[0].videoAvailable).toBe(false);
    expect(result.items[0].video).toBeNull();
    expect(result.items[0].unavailableMessage?.en).toMatch(/no longer available/i);
  });
});
