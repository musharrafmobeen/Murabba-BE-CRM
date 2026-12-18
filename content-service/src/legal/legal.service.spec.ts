import { describe, expect, it, vi, beforeEach } from 'vitest';
import { ErrorCode } from '../common/errors.js';
import { LegalService } from './legal.service.js';

const terms = {
  id: 'legal-1',
  kind: 'TERMS' as const,
  isActive: true,
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  en: {
    menuLabel: 'Terms & Conditions',
    title: 'Terms & Conditions',
    body: 'English terms body.',
  },
  ar: {
    menuLabel: 'الشروط والأحكام',
    title: 'الشروط والأحكام',
    body: 'نص الشروط بالعربية.',
  },
};

describe('LegalService', () => {
  const pages = {
    findOne: vi.fn(),
    find: vi.fn(),
    findOneBy: vi.fn(),
    create: vi.fn((data) => ({ id: 'legal-2', ...data })),
    save: vi.fn(async (row) => row),
    createQueryBuilder: vi.fn(() => ({
      update: () => ({
        set: () => ({
          where: () => ({ execute: vi.fn() }),
        }),
      }),
    })),
    remove: vi.fn(),
  };

  const service = new LegalService(pages as never);

  beforeEach(() => {
    vi.clearAllMocks();
    pages.findOne.mockResolvedValue(terms);
    pages.find.mockResolvedValue([terms]);
    pages.findOneBy.mockResolvedValue(terms);
  });

  it('returns bilingual terms', async () => {
    const body = await service.getTerms();
    expect(body.kind).toBe('TERMS');
    expect(body.en.menuLabel).toMatch(/Terms/i);
    expect(body.ar.menuLabel).toContain('الشروط');
    expect(body.updatedAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('creates a privacy page', async () => {
    const created = await service.create({
      kind: 'PRIVACY',
      en: {
        menuLabel: 'Privacy Policy',
        title: 'Privacy Policy',
        body: 'Privacy body',
      },
      ar: {
        menuLabel: 'سياسة الخصوصية',
        title: 'سياسة الخصوصية',
        body: 'نص الخصوصية',
      },
    });
    expect(created.kind).toBe('PRIVACY');
    expect(pages.save).toHaveBeenCalled();
  });

  it('throws when missing', async () => {
    pages.findOneBy.mockResolvedValue(null);
    await expect(service.getById('missing')).rejects.toMatchObject({
      response: { error: ErrorCode.CONTENT_NOT_FOUND },
    });
  });
});
