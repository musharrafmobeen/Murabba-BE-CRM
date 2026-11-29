import { describe, expect, it, vi } from 'vitest';
import { TagsService } from './tags.service.js';

describe('TagsService.normalizeSlug', () => {
  const service = new TagsService(
    { findOne: vi.fn(), save: vi.fn(), create: vi.fn() } as never,
    { find: vi.fn(), delete: vi.fn(), save: vi.fn(), create: vi.fn() } as never,
  );

  it('lowercases and slugifies', () => {
    expect(service.normalizeSlug('  Sea View ')).toBe('sea-view');
    expect(service.normalizeSlug('Villa!!')).toBe('villa');
  });
});
