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
  };
  const engagement = {
    syncReport: vi.fn(async () => undefined),
  };

  let service: ReportsService;

  beforeEach(() => {
    vi.clearAllMocks();
    posts.findOne.mockResolvedValue({ id: 'v1', status: 'PUBLISHED' });
    reports.count.mockResolvedValue(0);
    reports.findOne.mockResolvedValue(null);
    service = new ReportsService(
      reports as never,
      posts as never,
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
});
