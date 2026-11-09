import { readFileSync } from 'node:fs';
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Client, type ClientOptions, types } from 'cassandra-driver';
import type { VideoDocument } from './video-document.js';
import type { VideoStore } from './video-store.js';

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
    await this.client.execute(
      `INSERT INTO videos_by_id (
        video_id, post_id, city_id, city_name_en, city_name_ar, district,
        property_type, title, price, thumbnail_url, advertiser_id,
        advertiser_username, status, published_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        types.Uuid.fromString(doc.videoId),
        types.Uuid.fromString(doc.postId),
        types.Uuid.fromString(doc.cityId),
        doc.cityNameEn,
        doc.cityNameAr,
        doc.district,
        doc.propertyType,
        doc.title,
        doc.price,
        doc.thumbnailUrl,
        types.Uuid.fromString(doc.advertiserId),
        doc.advertiserUsername,
        doc.status,
        publishedAt,
      ],
      { prepare: true },
    );
    await this.client.execute(
      `INSERT INTO videos_by_city (city_id, published_at, video_id, property_type)
       VALUES (?, ?, ?, ?)`,
      [
        types.Uuid.fromString(doc.cityId),
        publishedAt,
        types.Uuid.fromString(doc.videoId),
        doc.propertyType,
      ],
      { prepare: true },
    );
  }

  async remove(videoId: string): Promise<void> {
    if (!this.client) return;
    const row = await this.client.execute(
      `SELECT city_id, published_at FROM videos_by_id WHERE video_id = ?`,
      [types.Uuid.fromString(videoId)],
      { prepare: true },
    );
    const existing = row.first();
    await this.client.execute(
      `DELETE FROM videos_by_id WHERE video_id = ?`,
      [types.Uuid.fromString(videoId)],
      { prepare: true },
    );
    if (existing) {
      await this.client.execute(
        `DELETE FROM videos_by_city WHERE city_id = ? AND published_at = ? AND video_id = ?`,
        [
          existing.city_id,
          existing.published_at,
          types.Uuid.fromString(videoId),
        ],
        { prepare: true },
      );
    }
  }

  async getByIds(ids: string[]): Promise<VideoDocument[]> {
    if (!this.client || !ids.length) return [];
    const docs: VideoDocument[] = [];
    for (const id of ids) {
      const result = await this.client.execute(
        `SELECT * FROM videos_by_id WHERE video_id = ?`,
        [types.Uuid.fromString(id)],
        { prepare: true },
      );
      const row = result.first();
      if (row && row.status === 'PUBLISHED') {
        docs.push(mapRow(row));
      }
    }
    return docs;
  }

  async listByCity(
    cityId: string,
    opts: { propertyType?: string; limit: number; offset: number },
  ) {
    if (!this.client) return { items: [], total: 0 };

    const result = await this.client.execute(
      `SELECT video_id, property_type FROM videos_by_city WHERE city_id = ?`,
      [types.Uuid.fromString(cityId)],
      { prepare: true },
    );

    let ids = result.rows.map((r) => String(r.video_id));
    if (opts.propertyType) {
      const type = opts.propertyType.toLowerCase();
      ids = result.rows
        .filter((r) => String(r.property_type ?? '').toLowerCase() === type)
        .map((r) => String(r.video_id));
    }

    const total = ids.length;
    const page = ids.slice(opts.offset, opts.offset + opts.limit);
    const items = await this.getByIds(page);
    return { items, total };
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

function mapRow(row: types.Row): VideoDocument {
  return {
    videoId: String(row.video_id),
    postId: String(row.post_id),
    cityId: String(row.city_id),
    cityNameEn: row.city_name_en ?? '',
    cityNameAr: row.city_name_ar ?? '',
    district: row.district ?? null,
    propertyType: row.property_type ?? null,
    title: row.title ?? '',
    price: row.price ?? null,
    thumbnailUrl: row.thumbnail_url ?? null,
    advertiserId: String(row.advertiser_id),
    advertiserUsername: row.advertiser_username ?? '',
    status: row.status === 'INACTIVE' ? 'INACTIVE' : 'PUBLISHED',
    publishedAt: new Date(row.published_at).toISOString(),
  };
}
