import { readFileSync } from 'node:fs';
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Client, type ClientOptions, types } from 'cassandra-driver';
import type { VideoDocument, VideoMediaItem } from './video-document.js';
import type { StoreListOpts, VideoStore } from './video-store.js';
import type {
  ScyllaCommentRow,
  ScyllaLikeRow,
  ScyllaReactionRow,
  ScyllaReportRow,
} from './scylla-engagement.types.js';

/**
 * Scylla table-per-query store for published posts/listings.
 *
 * Keyed reads (id / city / advertiser / property type) hit these tables
 * directly. Free-text search still goes OpenSearch → hydrate via posts_by_id.
 */
@Injectable()
export class ScyllaVideoStore
  implements VideoStore, OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(ScyllaVideoStore.name);
  private client: Client | null = null;
  private keyspace: string;

  constructor(private readonly config: ConfigService) {
    this.keyspace = this.config.get<string>('SCYLLA_KEYSPACE') || 'metr';
  }

  enabled() {
    return this.client != null;
  }

  async onModuleInit() {
    const raw = this.config.get<string>('SCYLLA_CONTACT_POINTS')?.trim();
    if (!raw) return;

    const contactPoints = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const localDataCenter =
      this.config.get<string>('SCYLLA_DATACENTER')?.trim() || 'datacenter1';
    const options = this.buildClientOptions(contactPoints, localDataCenter);

    try {
      const bootstrap = new Client(options);
      await bootstrap.connect();
      const rf = Number(this.config.get('SCYLLA_REPLICATION_FACTOR') ?? 1);
      await bootstrap.execute(`
        CREATE KEYSPACE IF NOT EXISTS ${this.keyspace}
        WITH replication = {
          'class': 'NetworkTopologyStrategy',
          '${localDataCenter}': ${Number.isFinite(rf) && rf > 0 ? rf : 3}
        }
      `);
      await bootstrap.shutdown();

      this.client = new Client({
        ...options,
        keyspace: this.keyspace,
      });
      await this.client.connect();
      await this.ensureTables();
      this.logger.log(
        `Scylla connected (${contactPoints.length} contact point(s), dc=${localDataCenter})`,
      );
    } catch (err) {
      this.logger.warn(`Scylla init failed: ${String(err)}`);
      this.client = null;
    }
  }

  async onModuleDestroy() {
    await this.client?.shutdown();
  }

  async upsert(doc: VideoDocument): Promise<void> {
    if (!this.client) return;
    const publishedAt = new Date(doc.publishedAt);
    const postId = types.Uuid.fromString(doc.postId);
    const cityId = types.Uuid.fromString(doc.cityId);
    const advertiserId = types.Uuid.fromString(doc.advertiserId);
    const propertyType = (doc.propertyType ?? '').toLowerCase() || 'unknown';

    const tagSlugs = (doc.tags ?? []).map((t) => t.toLowerCase()).filter(Boolean);

    const prevRes = await this.client.execute(
      `SELECT tags, published_at FROM posts_by_id WHERE post_id = ?`,
      [postId],
      { prepare: true },
    );
    const prevRow = prevRes.first();
    const prevTags = normalizeTagSet(prevRow?.tags);
    const prevPublishedAt = prevRow?.published_at
      ? new Date(prevRow.published_at)
      : publishedAt;

    await this.client.execute(
      `INSERT INTO posts_by_id (
        post_id, city_id, city_name_en, city_name_ar, district,
        property_type, title, description, price, thumbnail_url,
        advertiser_id, advertiser_username, status, published_at,
        like_count, comment_count, view_count, tags
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        postId,
        cityId,
        doc.cityNameEn,
        doc.cityNameAr,
        doc.district,
        propertyType,
        doc.title,
        doc.description,
        doc.price,
        doc.thumbnailUrl,
        advertiserId,
        doc.advertiserUsername,
        doc.status,
        publishedAt,
        doc.likeCount ?? 0,
        doc.commentCount ?? 0,
        doc.viewCount ?? 0,
        tagSlugs.length ? Array.from(new Set(tagSlugs)) : null,
      ],
      { prepare: true },
    );

    await this.client.execute(
      `INSERT INTO posts_by_city (city_id, published_at, post_id, property_type)
       VALUES (?, ?, ?, ?)`,
      [cityId, publishedAt, postId, propertyType],
      { prepare: true },
    );

    await this.client.execute(
      `INSERT INTO posts_by_advertiser (advertiser_id, published_at, post_id, property_type)
       VALUES (?, ?, ?, ?)`,
      [advertiserId, publishedAt, postId, propertyType],
      { prepare: true },
    );

    await this.client.execute(
      `INSERT INTO posts_by_property_type (property_type, published_at, post_id, city_id)
       VALUES (?, ?, ?, ?)`,
      [propertyType, publishedAt, postId, cityId],
      { prepare: true },
    );

    // Legacy aliases (video_id === post_id) for older readers
    await this.client.execute(
      `INSERT INTO videos_by_id (
        video_id, post_id, city_id, city_name_en, city_name_ar, district,
        property_type, title, price, thumbnail_url, advertiser_id,
        advertiser_username, status, published_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        postId,
        postId,
        cityId,
        doc.cityNameEn,
        doc.cityNameAr,
        doc.district,
        propertyType,
        doc.title,
        doc.price,
        doc.thumbnailUrl,
        advertiserId,
        doc.advertiserUsername,
        doc.status,
        publishedAt,
      ],
      { prepare: true },
    );
    await this.client.execute(
      `INSERT INTO videos_by_city (city_id, published_at, video_id, property_type)
       VALUES (?, ?, ?, ?)`,
      [cityId, publishedAt, postId, propertyType],
      { prepare: true },
    );

    await this.replaceMedia(doc.postId, doc.media ?? []);
    await this.replaceTags(
      doc.postId,
      publishedAt,
      tagSlugs,
      prevTags,
      prevPublishedAt,
    );
  }

  async remove(videoId: string): Promise<void> {
    if (!this.client) return;
    const postUuid = types.Uuid.fromString(videoId);
    const result = await this.client.execute(
      `SELECT city_id, advertiser_id, property_type, published_at, tags FROM posts_by_id WHERE post_id = ?`,
      [postUuid],
      { prepare: true },
    );
    const existing = result.first();

    await this.client.execute(`DELETE FROM posts_by_id WHERE post_id = ?`, [
      postUuid,
    ], { prepare: true });
    await this.client.execute(`DELETE FROM media_by_post WHERE post_id = ?`, [
      postUuid,
    ], { prepare: true });
    await this.client.execute(`DELETE FROM videos_by_id WHERE video_id = ?`, [
      postUuid,
    ], { prepare: true });

    if (!existing) return;

    const oldTags = normalizeTagSet(existing.tags);
    for (const tag of oldTags) {
      await this.client.execute(
        `DELETE FROM posts_by_tag WHERE tag = ? AND published_at = ? AND post_id = ?`,
        [tag, existing.published_at, postUuid],
        { prepare: true },
      );
    }

    await this.client.execute(
      `DELETE FROM posts_by_city WHERE city_id = ? AND published_at = ? AND post_id = ?`,
      [existing.city_id, existing.published_at, postUuid],
      { prepare: true },
    );
    await this.client.execute(
      `DELETE FROM posts_by_advertiser WHERE advertiser_id = ? AND published_at = ? AND post_id = ?`,
      [existing.advertiser_id, existing.published_at, postUuid],
      { prepare: true },
    );
    await this.client.execute(
      `DELETE FROM posts_by_property_type WHERE property_type = ? AND published_at = ? AND post_id = ?`,
      [existing.property_type, existing.published_at, postUuid],
      { prepare: true },
    );
    await this.client.execute(
      `DELETE FROM videos_by_city WHERE city_id = ? AND published_at = ? AND video_id = ?`,
      [existing.city_id, existing.published_at, postUuid],
      { prepare: true },
    );
  }

  async getByIds(ids: string[]): Promise<VideoDocument[]> {
    if (!this.client || !ids.length) return [];
    const docs: VideoDocument[] = [];
    for (const id of ids) {
      const result = await this.client.execute(
        `SELECT * FROM posts_by_id WHERE post_id = ?`,
        [types.Uuid.fromString(id)],
        { prepare: true },
      );
      const row = result.first();
      if (row && row.status === 'PUBLISHED') {
        const media = await this.loadMedia(id);
        docs.push(mapPostRow(row, media));
      }
    }
    return docs;
  }

  async listByCity(cityId: string, opts: StoreListOpts) {
    if (!this.client) return { items: [], total: 0 };
    return this.listFromIndex(
      `SELECT post_id, property_type FROM posts_by_city WHERE city_id = ?`,
      [types.Uuid.fromString(cityId)],
      opts,
    );
  }

  async listByAdvertiser(advertiserId: string, opts: StoreListOpts) {
    if (!this.client) return { items: [], total: 0 };
    return this.listFromIndex(
      `SELECT post_id, property_type FROM posts_by_advertiser WHERE advertiser_id = ?`,
      [types.Uuid.fromString(advertiserId)],
      opts,
    );
  }

  async listByPropertyType(
    propertyType: string,
    opts: { limit: number; offset: number },
  ) {
    const type = propertyType.toLowerCase();
    return this.listFromIndex(
      `SELECT post_id, property_type FROM posts_by_property_type WHERE property_type = ?`,
      [type],
      { ...opts, propertyType: undefined },
    );
  }

  private async listFromIndex(
    cql: string,
    params: unknown[],
    opts: StoreListOpts,
  ) {
    if (!this.client) return { items: [], total: 0 };

    const result = await this.client.execute(cql, params, { prepare: true });
    let ids = result.rows.map((r) => String(r.post_id));
    if (opts.propertyType) {
      const type = opts.propertyType.toLowerCase();
      ids = result.rows
        .filter((r) => String(r.property_type ?? '').toLowerCase() === type)
        .map((r) => String(r.post_id));
    }

    const total = ids.length;
    const page = ids.slice(opts.offset, opts.offset + opts.limit);
    const items = await this.getByIds(page);
    return { items, total };
  }

  private async replaceMedia(postId: string, media: VideoMediaItem[]) {
    if (!this.client) return;
    const postUuid = types.Uuid.fromString(postId);
    await this.client.execute(`DELETE FROM media_by_post WHERE post_id = ?`, [
      postUuid,
    ], { prepare: true });
    for (const item of media) {
      await this.client.execute(
        `INSERT INTO media_by_post (post_id, sort_order, media_id, kind, url)
         VALUES (?, ?, ?, ?, ?)`,
        [
          postUuid,
          item.sortOrder,
          types.Uuid.fromString(item.id),
          item.kind,
          item.url,
        ],
        { prepare: true },
      );
    }
  }

  private async replaceTags(
    postId: string,
    publishedAt: Date,
    tags: string[],
    prevTags: string[],
    prevPublishedAt: Date,
  ) {
    if (!this.client) return;
    const postUuid = types.Uuid.fromString(postId);
    for (const tag of prevTags) {
      await this.client.execute(
        `DELETE FROM posts_by_tag WHERE tag = ? AND published_at = ? AND post_id = ?`,
        [tag, prevPublishedAt, postUuid],
        { prepare: true },
      );
    }
    for (const tag of tags) {
      await this.client.execute(
        `INSERT INTO posts_by_tag (tag, published_at, post_id) VALUES (?, ?, ?)`,
        [tag, publishedAt, postUuid],
        { prepare: true },
      );
    }
  }

  private async loadMedia(postId: string): Promise<VideoMediaItem[]> {
    if (!this.client) return [];
    const result = await this.client.execute(
      `SELECT media_id, kind, url, sort_order FROM media_by_post WHERE post_id = ?`,
      [types.Uuid.fromString(postId)],
      { prepare: true },
    );
    return result.rows.map((r) => ({
      id: String(r.media_id),
      kind: r.kind === 'VIDEO' ? 'VIDEO' : 'IMAGE',
      url: r.url ?? '',
      sortOrder: Number(r.sort_order ?? 0),
    }));
  }

  private async ensureTables() {
    if (!this.client) return;

    await this.client.execute(`
      CREATE TABLE IF NOT EXISTS posts_by_id (
        post_id uuid PRIMARY KEY,
        city_id uuid,
        city_name_en text,
        city_name_ar text,
        district text,
        property_type text,
        title text,
        description text,
        price double,
        thumbnail_url text,
        advertiser_id uuid,
        advertiser_username text,
        status text,
        published_at timestamp
      )
    `);

    await this.client.execute(`
      CREATE TABLE IF NOT EXISTS posts_by_city (
        city_id uuid,
        published_at timestamp,
        post_id uuid,
        property_type text,
        PRIMARY KEY (city_id, published_at, post_id)
      ) WITH CLUSTERING ORDER BY (published_at DESC, post_id ASC)
    `);

    await this.client.execute(`
      CREATE TABLE IF NOT EXISTS posts_by_advertiser (
        advertiser_id uuid,
        published_at timestamp,
        post_id uuid,
        property_type text,
        PRIMARY KEY (advertiser_id, published_at, post_id)
      ) WITH CLUSTERING ORDER BY (published_at DESC, post_id ASC)
    `);

    await this.client.execute(`
      CREATE TABLE IF NOT EXISTS posts_by_property_type (
        property_type text,
        published_at timestamp,
        post_id uuid,
        city_id uuid,
        PRIMARY KEY (property_type, published_at, post_id)
      ) WITH CLUSTERING ORDER BY (published_at DESC, post_id ASC)
    `);

    await this.client.execute(`
      CREATE TABLE IF NOT EXISTS media_by_post (
        post_id uuid,
        sort_order int,
        media_id uuid,
        kind text,
        url text,
        PRIMARY KEY (post_id, sort_order, media_id)
      ) WITH CLUSTERING ORDER BY (sort_order ASC, media_id ASC)
    `);

    // Keep legacy tables for older data / dual-write
    await this.client.execute(`
      CREATE TABLE IF NOT EXISTS videos_by_id (
        video_id uuid PRIMARY KEY,
        post_id uuid,
        city_id uuid,
        city_name_en text,
        city_name_ar text,
        district text,
        property_type text,
        title text,
        price double,
        thumbnail_url text,
        advertiser_id uuid,
        advertiser_username text,
        status text,
        published_at timestamp
      )
    `);
    await this.client.execute(`
      CREATE TABLE IF NOT EXISTS videos_by_city (
        city_id uuid,
        published_at timestamp,
        video_id uuid,
        property_type text,
        PRIMARY KEY (city_id, published_at, video_id)
      ) WITH CLUSTERING ORDER BY (published_at DESC, video_id ASC)
    `);

    await this.ensureEngagementTables();
  }

  /**
   * Post-related engagement tables (likes / comments / reports).
   * Postgres remains source of truth; Scylla is dual-written for keyed reads.
   */
  private async ensureEngagementTables() {
    if (!this.client) return;

    // Counters on the post document (additive columns for existing clusters)
    await this.safeAlter(
      `ALTER TABLE posts_by_id ADD like_count int`,
    );
    await this.safeAlter(
      `ALTER TABLE posts_by_id ADD comment_count int`,
    );
    await this.safeAlter(`ALTER TABLE posts_by_id ADD view_count int`);
    await this.safeAlter(`ALTER TABLE posts_by_id ADD tags set<text>`);

    await this.client.execute(`
      CREATE TABLE IF NOT EXISTS posts_by_tag (
        tag text,
        published_at timestamp,
        post_id uuid,
        PRIMARY KEY (tag, published_at, post_id)
      ) WITH CLUSTERING ORDER BY (published_at DESC, post_id ASC)
    `);

    await this.client.execute(`
      CREATE TABLE IF NOT EXISTS likes_by_video (
        video_id uuid,
        user_id uuid,
        liked_at timestamp,
        PRIMARY KEY ((video_id), user_id)
      )
    `);
    await this.client.execute(`
      CREATE TABLE IF NOT EXISTS likes_by_user (
        user_id uuid,
        video_id uuid,
        liked_at timestamp,
        PRIMARY KEY ((user_id), video_id)
      )
    `);

    await this.client.execute(`
      CREATE TABLE IF NOT EXISTS comments_by_video (
        video_id uuid,
        created_at timestamp,
        comment_id uuid,
        user_id uuid,
        parent_id uuid,
        body text,
        status text,
        PRIMARY KEY ((video_id), created_at, comment_id)
      ) WITH CLUSTERING ORDER BY (created_at DESC, comment_id ASC)
    `);
    await this.client.execute(`
      CREATE TABLE IF NOT EXISTS comments_by_id (
        comment_id uuid PRIMARY KEY,
        video_id uuid,
        created_at timestamp,
        user_id uuid,
        parent_id uuid,
        body text,
        status text
      )
    `);

    await this.client.execute(`
      CREATE TABLE IF NOT EXISTS comment_reactions_by_comment (
        comment_id uuid,
        user_id uuid,
        type text,
        updated_at timestamp,
        PRIMARY KEY ((comment_id), user_id)
      )
    `);

    await this.client.execute(`
      CREATE TABLE IF NOT EXISTS reports_by_video (
        video_id uuid,
        created_at timestamp,
        report_id uuid,
        reporter_id uuid,
        category text,
        message text,
        status text,
        PRIMARY KEY ((video_id), created_at, report_id)
      ) WITH CLUSTERING ORDER BY (created_at DESC, report_id ASC)
    `);
  }

  private async safeAlter(cql: string) {
    if (!this.client) return;
    try {
      await this.client.execute(cql);
    } catch (err) {
      const msg = String(err);
      // Column already exists / InvalidRequest — ignore for idempotent boot.
      if (!/already exists|InvalidRequest|code=2200/i.test(msg)) {
        this.logger.warn(`Scylla ALTER skipped: ${msg}`);
      }
    }
  }

  async upsertLike(row: ScyllaLikeRow): Promise<void> {
    if (!this.client) return;
    const videoId = types.Uuid.fromString(row.videoId);
    const userId = types.Uuid.fromString(row.userId);
    await this.client.execute(
      `INSERT INTO likes_by_video (video_id, user_id, liked_at) VALUES (?, ?, ?)`,
      [videoId, userId, row.likedAt],
      { prepare: true },
    );
    await this.client.execute(
      `INSERT INTO likes_by_user (user_id, video_id, liked_at) VALUES (?, ?, ?)`,
      [userId, videoId, row.likedAt],
      { prepare: true },
    );
  }

  async removeLike(videoId: string, userId: string): Promise<void> {
    if (!this.client) return;
    const v = types.Uuid.fromString(videoId);
    const u = types.Uuid.fromString(userId);
    await this.client.execute(
      `DELETE FROM likes_by_video WHERE video_id = ? AND user_id = ?`,
      [v, u],
      { prepare: true },
    );
    await this.client.execute(
      `DELETE FROM likes_by_user WHERE user_id = ? AND video_id = ?`,
      [u, v],
      { prepare: true },
    );
  }

  async setPostLikeCount(videoId: string, likeCount: number): Promise<void> {
    if (!this.client) return;
    await this.client.execute(
      `UPDATE posts_by_id SET like_count = ? WHERE post_id = ?`,
      [likeCount, types.Uuid.fromString(videoId)],
      { prepare: true },
    );
  }

  async upsertComment(row: ScyllaCommentRow): Promise<void> {
    if (!this.client) return;
    const videoId = types.Uuid.fromString(row.videoId);
    const commentId = types.Uuid.fromString(row.id);
    const userId = types.Uuid.fromString(row.userId);
    const parentId = row.parentId
      ? types.Uuid.fromString(row.parentId)
      : null;
    await this.client.execute(
      `INSERT INTO comments_by_video (
        video_id, created_at, comment_id, user_id, parent_id, body, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        videoId,
        row.createdAt,
        commentId,
        userId,
        parentId,
        row.body,
        row.status,
      ],
      { prepare: true },
    );
    await this.client.execute(
      `INSERT INTO comments_by_id (
        comment_id, video_id, created_at, user_id, parent_id, body, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        commentId,
        videoId,
        row.createdAt,
        userId,
        parentId,
        row.body,
        row.status,
      ],
      { prepare: true },
    );
  }

  async softDeleteComment(row: ScyllaCommentRow): Promise<void> {
    if (!this.client) return;
    await this.upsertComment({ ...row, status: 'DELETED', body: '' });
  }

  async setPostCommentCount(
    videoId: string,
    commentCount: number,
  ): Promise<void> {
    if (!this.client) return;
    await this.client.execute(
      `UPDATE posts_by_id SET comment_count = ? WHERE post_id = ?`,
      [commentCount, types.Uuid.fromString(videoId)],
      { prepare: true },
    );
  }

  async upsertCommentReaction(row: ScyllaReactionRow): Promise<void> {
    if (!this.client) return;
    await this.client.execute(
      `INSERT INTO comment_reactions_by_comment (comment_id, user_id, type, updated_at)
       VALUES (?, ?, ?, ?)`,
      [
        types.Uuid.fromString(row.commentId),
        types.Uuid.fromString(row.userId),
        row.type,
        row.updatedAt,
      ],
      { prepare: true },
    );
  }

  async removeCommentReaction(
    commentId: string,
    userId: string,
  ): Promise<void> {
    if (!this.client) return;
    await this.client.execute(
      `DELETE FROM comment_reactions_by_comment WHERE comment_id = ? AND user_id = ?`,
      [types.Uuid.fromString(commentId), types.Uuid.fromString(userId)],
      { prepare: true },
    );
  }

  async upsertReport(row: ScyllaReportRow): Promise<void> {
    if (!this.client) return;
    await this.client.execute(
      `INSERT INTO reports_by_video (
        video_id, created_at, report_id, reporter_id, category, message, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        types.Uuid.fromString(row.videoId),
        row.createdAt,
        types.Uuid.fromString(row.id),
        types.Uuid.fromString(row.reporterId),
        row.category,
        row.message,
        row.status,
      ],
      { prepare: true },
    );
  }

  private buildClientOptions(
    contactPoints: string[],
    localDataCenter: string,
  ): ClientOptions {
    const username = this.config.get<string>('SCYLLA_USERNAME')?.trim();
    const password = this.config.get<string>('SCYLLA_PASSWORD')?.trim();
    const useSsl = this.config.get<string>('SCYLLA_SSL') === 'true';
    const caPath = this.config.get<string>('SCYLLA_CA_PATH')?.trim();
    const port = Number(this.config.get('SCYLLA_PORT') ?? (useSsl ? 9142 : 9042));

    const options: ClientOptions = {
      contactPoints,
      localDataCenter,
      protocolOptions: { port: Number.isFinite(port) ? port : 9042 },
      socketOptions: { connectTimeout: 20000 },
    };

    if (username && password) {
      options.credentials = { username, password };
    }

    if (useSsl) {
      options.sslOptions = caPath
        ? { ca: [readFileSync(caPath)], rejectUnauthorized: true }
        : { rejectUnauthorized: false };
    }

    return options;
  }
}

function normalizeTagSet(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map(String);
  if (raw instanceof Set) return [...raw].map(String);
  return [];
}

function mapPostRow(row: types.Row, media: VideoMediaItem[]): VideoDocument {
  return {
    videoId: String(row.post_id),
    postId: String(row.post_id),
    cityId: String(row.city_id),
    cityNameEn: row.city_name_en ?? '',
    cityNameAr: row.city_name_ar ?? '',
    district: row.district ?? null,
    propertyType: row.property_type ?? null,
    title: row.title ?? '',
    description: row.description ?? null,
    price: row.price ?? null,
    thumbnailUrl: row.thumbnail_url ?? null,
    advertiserId: String(row.advertiser_id),
    advertiserUsername: row.advertiser_username ?? '',
    status: row.status === 'INACTIVE' ? 'INACTIVE' : 'PUBLISHED',
    publishedAt: new Date(row.published_at).toISOString(),
    media,
    likeCount: Number(row.like_count ?? 0),
    commentCount: Number(row.comment_count ?? 0),
    viewCount: Number(row.view_count ?? 0),
    tags: normalizeTagSet(row.tags),
  };
}
