import { Client } from '@opensearch-project/opensearch';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { VideoDocument } from './video-document.js';
import type { VideoIndex, VideoSearchQuery } from './video-index.js';

@Injectable()
export class ElasticsearchVideoIndex implements VideoIndex, OnModuleInit {
  private readonly logger = new Logger(ElasticsearchVideoIndex.name);
  private client: Client | null = null;
  private indexName: string;

  constructor(private readonly config: ConfigService) {
    this.indexName =
      this.config.get<string>('ELASTICSEARCH_INDEX') || 'metr_videos';
  }

  async onModuleInit() {
    const node = this.config.get<string>('ELASTICSEARCH_NODE')?.trim();
    if (!node) return;
    const username = this.config.get<string>('ELASTICSEARCH_USERNAME')?.trim();
    const password = this.config.get<string>('ELASTICSEARCH_PASSWORD') ?? '';
    this.client = new Client({
      node,
      ...(username ? { auth: { username, password } } : {}),
      ssl: { rejectUnauthorized: true },
    });
    try {
      const existsRes = await this.client.indices.exists({
        index: this.indexName,
      });
      const exists =
        typeof existsRes.body === 'boolean'
          ? existsRes.body
          : existsRes.statusCode === 200;
      if (!exists) {
        await this.client.indices.create({
          index: this.indexName,
          body: {
            mappings: {
              properties: {
                videoId: { type: 'keyword' },
                postId: { type: 'keyword' },
                cityId: { type: 'keyword' },
                cityNameEn: {
                  type: 'text',
                  fields: { keyword: { type: 'keyword' } },
                },
                cityNameAr: {
                  type: 'text',
                  fields: { keyword: { type: 'keyword' } },
                },
                district: { type: 'text' },
                propertyType: { type: 'keyword' },
                title: { type: 'text' },
                price: { type: 'double' },
                thumbnailUrl: { type: 'keyword', index: false },
                advertiserId: { type: 'keyword' },
                advertiserUsername: { type: 'keyword' },
                status: { type: 'keyword' },
                publishedAt: { type: 'date' },
                likeCount: { type: 'integer' },
                commentCount: { type: 'integer' },
                viewCount: { type: 'integer' },
                tags: { type: 'keyword' },
              },
            },
          },
        });
      } else {
        // Best-effort mapping updates for existing indexes
        await this.client.indices
          .putMapping({
            index: this.indexName,
            body: {
              properties: {
                likeCount: { type: 'integer' },
                commentCount: { type: 'integer' },
                viewCount: { type: 'integer' },
                tags: { type: 'keyword' },
              },
            },
          })
          .catch(() => undefined);
      }
      this.logger.log(`OpenSearch index ready: ${this.indexName}`);
    } catch (err) {
      this.logger.warn(`OpenSearch init failed: ${String(err)}`);
      this.client = null;
    }
  }

  enabled() {
    return this.client != null;
  }

  async upsert(doc: VideoDocument): Promise<void> {
    if (!this.client) return;
    await this.client.index({
      index: this.indexName,
      id: doc.videoId,
      body: {
        ...doc,
        propertyType: doc.propertyType?.toLowerCase() ?? null,
        tags: (doc.tags ?? []).map((t) => t.toLowerCase()),
        likeCount: doc.likeCount ?? 0,
        commentCount: doc.commentCount ?? 0,
        viewCount: doc.viewCount ?? 0,
      },
      refresh: true,
    });
  }

  async remove(videoId: string): Promise<void> {
    if (!this.client) return;
    await this.client
      .delete({ index: this.indexName, id: videoId, refresh: true })
      .catch(() => undefined);
  }

  async searchIds(
    query: VideoSearchQuery,
  ): Promise<{ ids: string[]; total: number }> {
    if (!this.client) return { ids: [], total: 0 };

    const filter = buildFilters(query);
    const must = buildMust(query);
    const sort = buildSort(query);

    const result = await this.client.search({
      index: this.indexName,
      from: query.offset,
      size: query.limit,
      body: {
        _source: false,
        query: {
          bool: {
            filter,
            must: must.length ? must : [{ match_all: {} }],
          },
        },
        sort,
      },
    });

    const body = result.body;
    const total =
      typeof body.hits.total === 'number'
        ? body.hits.total
        : (body.hits.total?.value ?? 0);

    return {
      ids: body.hits.hits
        .map((h: { _id?: string }) => h._id)
        .filter((id: string | undefined): id is string => Boolean(id)),
      total,
    };
  }

  async search(
    query: VideoSearchQuery,
  ): Promise<{ items: VideoDocument[]; total: number }> {
    if (!this.client) return { items: [], total: 0 };

    const filter = buildFilters(query);
    const must = buildMust(query);
    const sort = buildSort(query);

    const result = await this.client.search({
      index: this.indexName,
      from: query.offset,
      size: query.limit,
      body: {
        query: {
          bool: {
            filter,
            must: must.length ? must : [{ match_all: {} }],
          },
        },
        sort,
      },
    });

    const body = result.body;
    const total =
      typeof body.hits.total === 'number'
        ? body.hits.total
        : (body.hits.total?.value ?? 0);

    return {
      items: body.hits.hits
        .map((h: { _source?: VideoDocument }) => h._source)
        .filter((s: VideoDocument | undefined): s is VideoDocument =>
          Boolean(s),
        ),
      total,
    };
  }
}

function buildFilters(query: VideoSearchQuery): object[] {
  const filter: object[] = [{ term: { status: 'PUBLISHED' } }];
  if (query.cityId) filter.push({ term: { cityId: query.cityId } });
  if (query.propertyType) {
    filter.push({
      term: { propertyType: query.propertyType.toLowerCase() },
    });
  }
  if (query.minPrice != null || query.maxPrice != null) {
    const range: Record<string, number> = {};
    if (query.minPrice != null) range.gte = query.minPrice;
    if (query.maxPrice != null) range.lte = query.maxPrice;
    filter.push({ range: { price: range } });
  }
  const tags = (query.tags ?? []).map((t) => t.toLowerCase()).filter(Boolean);
  if (tags.length) {
    if ((query.tagMode ?? 'ANY') === 'ALL') {
      for (const tag of tags) filter.push({ term: { tags: tag } });
    } else {
      filter.push({ terms: { tags } });
    }
  }
  return filter;
}

function buildMust(query: VideoSearchQuery): object[] {
  const must: object[] = [];
  if (query.q?.trim()) {
    must.push({
      multi_match: {
        query: query.q.trim(),
        fields: [
          'title',
          'cityNameEn',
          'cityNameAr',
          'district',
          'advertiserUsername',
          'tags',
        ],
        type: 'best_fields',
        fuzziness: 'AUTO',
      },
    });
  }
  return must;
}

function buildSort(query: VideoSearchQuery): object[] {
  const sort = query.sort ?? 'newest';
  if (sort === 'liked') return [{ likeCount: { order: 'desc' } }, { publishedAt: { order: 'desc' } }];
  if (sort === 'viewed') return [{ viewCount: { order: 'desc' } }, { publishedAt: { order: 'desc' } }];
  return [{ publishedAt: { order: 'desc' } }];
}
