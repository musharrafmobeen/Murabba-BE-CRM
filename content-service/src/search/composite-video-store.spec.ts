import { describe, expect, it, vi, beforeEach } from 'vitest';
import { CompositeVideoStore } from './composite-video-store.js';
import type { VideoDocument } from './video-document.js';

const doc: VideoDocument = {
  videoId: 'p1',
  postId: 'p1',
  cityId: 'c1',
  cityNameEn: 'Riyadh',
  cityNameAr: 'الرياض',
  district: null,
  propertyType: 'villa',
  title: 't',
  description: 'd',
  price: 1,
  thumbnailUrl: null,
  advertiserId: 'a1',
  advertiserUsername: 'adv',
  status: 'PUBLISHED',
  publishedAt: '2026-01-01T00:00:00.000Z',
  media: [],
};

describe('CompositeVideoStore priority (Scylla then Postgres)', () => {
  const scylla = {
    enabled: vi.fn(() => true),
    upsert: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
    getByIds: vi.fn(async () => [doc]),
    listByCity: vi.fn(async () => ({ items: [doc], total: 1 })),
    listByAdvertiser: vi.fn(async () => ({ items: [doc], total: 1 })),
    listByPropertyType: vi.fn(async () => ({ items: [doc], total: 1 })),
  };

  const postgres = {
    upsert: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
    getByIds: vi.fn(async () => [doc]),
    listByCity: vi.fn(async () => ({ items: [doc], total: 1 })),
    listByAdvertiser: vi.fn(async () => ({ items: [doc], total: 1 })),
    listByPropertyType: vi.fn(async () => ({ items: [doc], total: 1 })),
  };

  let store: CompositeVideoStore;

  beforeEach(() => {
    vi.clearAllMocks();
    scylla.enabled.mockReturnValue(true);
    store = new CompositeVideoStore(scylla as never, postgres as never);
  });

  it('reads from Scylla when enabled', async () => {
    await store.listByCity('c1', { limit: 10, offset: 0 });
    await store.getByIds(['p1']);
    await store.listByAdvertiser('a1', { limit: 10, offset: 0 });
    await store.listByPropertyType('villa', { limit: 10, offset: 0 });

    expect(scylla.listByCity).toHaveBeenCalled();
    expect(scylla.getByIds).toHaveBeenCalled();
    expect(scylla.listByAdvertiser).toHaveBeenCalled();
    expect(scylla.listByPropertyType).toHaveBeenCalled();
    expect(postgres.listByCity).not.toHaveBeenCalled();
    expect(postgres.getByIds).not.toHaveBeenCalled();
  });

  it('falls back to Postgres reads when Scylla disabled', async () => {
    scylla.enabled.mockReturnValue(false);
    await store.listByCity('c1', { limit: 10, offset: 0 });
    await store.getByIds(['p1']);
    expect(postgres.listByCity).toHaveBeenCalled();
    expect(postgres.getByIds).toHaveBeenCalled();
    expect(scylla.listByCity).not.toHaveBeenCalled();
  });

  it('upsert writes Postgres always and Scylla when enabled', async () => {
    await store.upsert(doc);
    expect(postgres.upsert).toHaveBeenCalledWith(doc);
    expect(scylla.upsert).toHaveBeenCalledWith(doc);

    scylla.enabled.mockReturnValue(false);
    vi.clearAllMocks();
    await store.upsert(doc);
    expect(postgres.upsert).toHaveBeenCalled();
    expect(scylla.upsert).not.toHaveBeenCalled();
  });
});
