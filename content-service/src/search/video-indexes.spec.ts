import { CompositeVideoIndex } from './composite-video-index.js';
import {
  ElasticsearchVideoIndex,
  buildFilters,
  buildMust,
  buildSort,
} from './elasticsearch-video-index.js';
import { PostgresVideoIndex } from './postgres-video-index.js';
import { PostgresVideoStore } from './postgres-video-store.js';
import { PublishSyncService } from './publish-sync.service.js';
import { ScyllaVideoStore } from './scylla-video-store.js';
import type { VideoDocument } from './video-document.js';

const doc = (over: Partial<VideoDocument> = {}): VideoDocument => ({
  videoId: 'p1',
  postId: 'p1',
  cityId: 'c1',
  cityNameEn: 'Riyadh',
  cityNameAr: 'الرياض',
  district: null,
  propertyType: 'Villa',
  title: 'Villa',
  description: null,
  price: 1,
  thumbnailUrl: null,
  advertiserId: 'a1',
  advertiserUsername: 'adv',
  status: 'PUBLISHED',
  publishedAt: '2026-01-01T00:00:00.000Z',
  media: [],
  tags: ['Pool'],
  ...over,
});

const post = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  advertiserId: 'a1',
  cityId: 'c1',
  city: 'Riyadh',
  district: null,
  street: 'Olaya',
  propertyType: 'villa',
  description: 'Big villa',
  price: '900000',
  coverMediaId: 'm2',
  publishedAt: new Date('2026-02-01T00:00:00.000Z'),
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  viewCount: 4,
  media: [
    { id: 'm2', kind: 'IMAGE', path: 'b.jpg', sortOrder: 1 },
    { id: 'm1', kind: 'VIDEO', path: 'a.mp4', sortOrder: 0 },
  ],
  ...over,
});

function mockQb(rows: unknown[], total = rows.length) {
  const qb: Record<string, ReturnType<typeof vi.fn>> = {};
  for (const m of [
    'where',
    'andWhere',
    'orderBy',
    'addOrderBy',
    'addSelect',
    'skip',
    'take',
    'leftJoinAndSelect',
  ]) {
    qb[m] = vi.fn(() => qb);
  }
  qb.clone = vi.fn(() => qb);
  qb.getCount = vi.fn(async () => total);
  qb.getMany = vi.fn(async () => rows);
  return qb;
}

describe('OpenSearch query builders', () => {
  it('always filters PUBLISHED and adds city/type/price/tag filters', () => {
    expect(buildFilters({ limit: 1, offset: 0 })).toEqual([
      { term: { status: 'PUBLISHED' } },
    ]);
    const filters = buildFilters({
      cityId: 'c1',
      propertyType: 'Villa',
      minPrice: 10,
      maxPrice: 20,
      tags: ['Pool', 'Garden'],
      limit: 1,
      offset: 0,
    });
    expect(filters).toContainEqual({ term: { cityId: 'c1' } });
    expect(filters).toContainEqual({ term: { propertyType: 'villa' } });
    expect(filters).toContainEqual({ range: { price: { gte: 10, lte: 20 } } });
    expect(filters).toContainEqual({ terms: { tags: ['pool', 'garden'] } });
  });

  it('ALL tag mode requires each tag', () => {
    const filters = buildFilters({
      tags: ['a', 'b'],
      tagMode: 'ALL',
      limit: 1,
      offset: 0,
    });
    expect(filters).toContainEqual({ term: { tags: 'a' } });
    expect(filters).toContainEqual({ term: { tags: 'b' } });
  });

  it('builds fuzzy text match only for non-empty q', () => {
    expect(buildMust({ q: '  ', limit: 1, offset: 0 })).toEqual([]);
    const [must] = buildMust({ q: ' villa ', limit: 1, offset: 0 }) as Array<{
      multi_match: { query: string };
    }>;
    expect(must.multi_match.query).toBe('villa');
  });

  it('sorts by newest, likes, or views', () => {
    expect(buildSort({ limit: 1, offset: 0 })).toEqual([
      { publishedAt: { order: 'desc' } },
    ]);
    expect(buildSort({ sort: 'liked', limit: 1, offset: 0 })[0]).toEqual({
      likeCount: { order: 'desc' },
    });
    expect(buildSort({ sort: 'viewed', limit: 1, offset: 0 })[0]).toEqual({
      viewCount: { order: 'desc' },
    });
  });
});

describe('ElasticsearchVideoIndex', () => {
  it('is a no-op when ELASTICSEARCH_NODE is unset', async () => {
    const es = new ElasticsearchVideoIndex({ get: () => undefined } as never);
    await es.onModuleInit();
    expect(es.enabled()).toBe(false);
    await expect(es.upsert(doc())).resolves.toBeUndefined();
    await expect(es.remove('p1')).resolves.toBeUndefined();
    await expect(es.searchIds({ limit: 1, offset: 0 })).resolves.toEqual({
      ids: [],
      total: 0,
    });
  });

  it('lowercases on upsert and maps search hits to ids', async () => {
    const es = new ElasticsearchVideoIndex({ get: () => undefined } as never);
    const client = {
      index: vi.fn(async () => ({})),
      delete: vi.fn(async () => ({})),
      search: vi.fn(async () => ({
        body: {
          hits: { total: { value: 2 }, hits: [{ _id: 'a' }, {}, { _id: 'b' }] },
        },
      })),
    };
    (es as unknown as { client: unknown }).client = client;

    await es.upsert(doc());
    expect(client.index).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'p1',
        body: expect.objectContaining({
          propertyType: 'villa',
          tags: ['pool'],
          likeCount: 0,
        }),
      }),
    );

    await expect(
      es.searchIds({ q: 'villa', limit: 5, offset: 10 }),
    ).resolves.toEqual({ ids: ['a', 'b'], total: 2 });
    expect(client.search).toHaveBeenCalledWith(
      expect.objectContaining({ from: 10, size: 5 }),
    );
  });
});

describe('CompositeVideoIndex', () => {
  const postgres = { upsert: vi.fn(), remove: vi.fn() };
  const elastic = {
    enabled: vi.fn(() => true),
    upsert: vi.fn(),
    remove: vi.fn(),
  };
  const index = new CompositeVideoIndex(elastic as never, postgres as never);

  beforeEach(() => vi.clearAllMocks());

  it('writes to Postgres and OpenSearch when enabled', async () => {
    await index.upsert(doc());
    await index.remove('p1');
    expect(postgres.upsert).toHaveBeenCalled();
    expect(elastic.upsert).toHaveBeenCalled();
    expect(postgres.remove).toHaveBeenCalledWith('p1');
    expect(elastic.remove).toHaveBeenCalledWith('p1');
  });

  it('skips OpenSearch when disabled and swallows its failures', async () => {
    elastic.enabled.mockReturnValueOnce(false);
    await index.upsert(doc());
    expect(elastic.upsert).not.toHaveBeenCalled();

    elastic.upsert.mockRejectedValueOnce(new Error('down'));
    await expect(index.upsert(doc())).resolves.toBeUndefined();
  });
});

describe('PostgresVideoIndex.search', () => {
  const posts = { createQueryBuilder: vi.fn() };
  const media = {
    find: vi.fn(async () => [{ id: 'm1', kind: 'IMAGE', path: 'a.jpg', sortOrder: 0 }]),
  };
  const cities = {
    findOne: vi.fn(async () => ({ nameEn: 'Riyadh', nameAr: 'الرياض' })),
  };
  const users = { findOne: vi.fn(async () => ({ username: 'adv' })) };
  const postTags = { find: vi.fn(async () => [{ tag: { slug: 'pool' } }, {}]) };
  const likes = { count: vi.fn(async () => 3) };
  const comments = { count: vi.fn(async () => 1) };
  const index = new PostgresVideoIndex(
    posts as never,
    media as never,
    cities as never,
    users as never,
    postTags as never,
    likes as never,
    comments as never,
  );

  it('applies every filter and maps rows to documents', async () => {
    const qb = mockQb([post({ coverMediaId: null })], 7);
    posts.createQueryBuilder.mockReturnValue(qb);

    const result = await index.search({
      cityId: 'c1',
      propertyType: 'villa',
      purpose: 'RENT',
      minPrice: 1,
      maxPrice: 2,
      minAreaSqm: 50,
      maxAreaSqm: 200,
      q: 'pool',
      tags: ['Pool'],
      tagMode: 'ALL',
      sort: 'liked',
      limit: 5,
      offset: 10,
    });

    const clauses = qb.andWhere.mock.calls.map((c) => String(c[0]));
    expect(clauses.some((c) => c.includes('cityId = :cityId'))).toBe(true);
    expect(clauses.some((c) => c.includes('propertyType'))).toBe(true);
    expect(clauses.some((c) => c.includes('adType'))).toBe(true);
    expect(clauses.some((c) => c.includes('>= :minPrice'))).toBe(true);
    expect(clauses.some((c) => c.includes('<= :maxPrice'))).toBe(true);
    expect(clauses.some((c) => c.includes('"areaSqm"') && c.includes('>= :minAreaSqm'))).toBe(true);
    expect(clauses.some((c) => c.includes('"areaSqm"') && c.includes('<= :maxAreaSqm'))).toBe(true);
    expect(clauses.some((c) => c.includes('ILIKE'))).toBe(true);
    expect(clauses.some((c) => c.includes('HAVING'))).toBe(true);
    expect(qb.orderBy).toHaveBeenCalledWith('like_sort', 'DESC');
    expect(qb.skip).toHaveBeenCalledWith(10);
    expect(qb.take).toHaveBeenCalledWith(5);

    expect(result.total).toBe(7);
    expect(result.items[0]).toMatchObject({
      videoId: 'p1',
      cityNameEn: 'Riyadh',
      advertiserUsername: 'adv',
      price: 900000,
      thumbnailUrl: '/uploads/a.jpg',
      tags: ['pool'],
      likeCount: 3,
      commentCount: 1,
      district: 'Olaya',
    });
  });

  it('upsert/remove are no-ops (Postgres posts are canonical)', async () => {
    await expect(index.upsert(doc())).resolves.toBeUndefined();
    await expect(index.remove('p1')).resolves.toBeUndefined();
  });
});

describe('PostgresVideoStore', () => {
  const index = { search: vi.fn(async () => ({ items: [], total: 0 })) };
  const tags = { slugsForPost: vi.fn(async () => ['pool']) };
  const posts = { find: vi.fn(), createQueryBuilder: vi.fn() };
  const media = { findOne: vi.fn() };
  const cities = { findOne: vi.fn(async () => null) };
  const users = { findOne: vi.fn(async () => ({ username: 'adv' })) };
  const store = new PostgresVideoStore(
    index as never,
    tags as never,
    posts as never,
    media as never,
    cities as never,
    users as never,
  );

  beforeEach(() => vi.clearAllMocks());

  it('getByIds keeps requested order and drops missing ids', async () => {
    await expect(store.getByIds([])).resolves.toEqual([]);
    posts.find.mockResolvedValue([
      post({ id: 'b', media: [] }),
      post({ id: 'a' }),
    ]);
    const docs = await store.getByIds(['a', 'missing', 'b']);
    expect(docs.map((d) => d.videoId)).toEqual(['a', 'b']);
    expect(docs[0].thumbnailUrl).toBe('/uploads/b.jpg');
    expect(docs[0].media.map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(docs[0].cityNameEn).toBe('Riyadh');
  });

  it('delegates city and property-type lists to the Postgres index', async () => {
    await store.listByCity('c1', { propertyType: 'villa', limit: 2, offset: 0 });
    expect(index.search).toHaveBeenCalledWith({
      cityId: 'c1',
      propertyType: 'villa',
      limit: 2,
      offset: 0,
    });
    await store.listByPropertyType('villa', { limit: 2, offset: 4 });
    expect(index.search).toHaveBeenLastCalledWith({
      propertyType: 'villa',
      limit: 2,
      offset: 4,
    });
  });

  it('lists an advertiser with total and type filter', async () => {
    const qb = mockQb([post()], 9);
    posts.createQueryBuilder.mockReturnValue(qb);
    const result = await store.listByAdvertiser('a1', {
      propertyType: 'Villa',
      limit: 1,
      offset: 0,
    });
    expect(result.total).toBe(9);
    expect(result.items).toHaveLength(1);
    expect(qb.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('propertyType'),
      { type: 'villa' },
    );
  });
});

describe('PublishSyncService', () => {
  const index = { upsert: vi.fn(), remove: vi.fn() };
  const store = { upsert: vi.fn(), remove: vi.fn() };
  const cities = {
    requireById: vi.fn(async () => ({ nameEn: 'Riyadh', nameAr: 'الرياض' })),
  };
  const tags = { slugsForPost: vi.fn(async () => ['pool']) };
  const users = { findOne: vi.fn(async () => ({ username: 'adv' })) };
  const media = { find: vi.fn(async (): Promise<unknown[]> => []) };
  const likes = { count: vi.fn(async () => 2) };
  const comments = { count: vi.fn(async () => 5) };
  const sync = new PublishSyncService(
    index as never,
    store as never,
    cities as never,
    tags as never,
    users as never,
    media as never,
    likes as never,
    comments as never,
  );

  beforeEach(() => vi.clearAllMocks());

  it('builds the document and writes it to store and index', async () => {
    const built = await sync.syncPublished(post() as never);
    expect(built).toMatchObject({
      videoId: 'p1',
      cityNameAr: 'الرياض',
      thumbnailUrl: '/uploads/b.jpg',
      advertiserUsername: 'adv',
      likeCount: 2,
      commentCount: 5,
      viewCount: 4,
      tags: ['pool'],
      publishedAt: '2026-02-01T00:00:00.000Z',
    });
    expect(built.media.map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(store.upsert).toHaveBeenCalledWith(built);
    expect(index.upsert).toHaveBeenCalledWith(built);
    expect(media.find).not.toHaveBeenCalled();
  });

  it('loads media from the repository when the post has none attached', async () => {
    media.find.mockResolvedValueOnce([
      { id: 'x', kind: 'IMAGE', path: 'x.jpg', sortOrder: 0 },
    ]);
    const built = await sync.syncPublished(
      post({ media: undefined, coverMediaId: null, cityId: null }) as never,
    );
    expect(built.thumbnailUrl).toBe('/uploads/x.jpg');
    expect(built.cityNameEn).toBe('Riyadh');
    expect(cities.requireById).not.toHaveBeenCalled();
  });

  it('removes from store and index', async () => {
    await sync.remove('p1');
    expect(store.remove).toHaveBeenCalledWith('p1');
    expect(index.remove).toHaveBeenCalledWith('p1');
  });
});

describe('ScyllaVideoStore without SCYLLA_CONTACT_POINTS', () => {
  it('stays disabled and every operation is a safe no-op', async () => {
    const scylla = new ScyllaVideoStore({ get: () => undefined } as never);
    await scylla.onModuleInit();
    expect(scylla.enabled()).toBe(false);
    await expect(scylla.upsert(doc())).resolves.toBeUndefined();
    await expect(scylla.remove('p1')).resolves.toBeUndefined();
    await expect(scylla.getByIds(['p1'])).resolves.toEqual([]);
    await expect(
      scylla.listByCity('c1', { limit: 1, offset: 0 }),
    ).resolves.toEqual({ items: [], total: 0 });
    await expect(
      scylla.listByAdvertiser('a1', { limit: 1, offset: 0 }),
    ).resolves.toEqual({ items: [], total: 0 });
    await expect(
      scylla.listByPropertyType('villa', { limit: 1, offset: 0 }),
    ).resolves.toEqual({ items: [], total: 0 });
    await expect(scylla.setPostLikeCount('p1', 1)).resolves.toBeUndefined();
    await expect(scylla.removeLike('p1', 'u1')).resolves.toBeUndefined();
    await expect(scylla.onModuleDestroy()).resolves.toBeUndefined();
  });
});
