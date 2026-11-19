import { Injectable } from '@nestjs/common';
import { PostgresVideoStore } from './postgres-video-store.js';
import { ScyllaVideoStore } from './scylla-video-store.js';
import type { VideoDocument } from './video-document.js';
import type { StoreListOpts, VideoStore } from './video-store.js';

@Injectable()
export class CompositeVideoStore implements VideoStore {
  constructor(
    private readonly scylla: ScyllaVideoStore,
    private readonly postgres: PostgresVideoStore,
  ) {}

  private active(): VideoStore {
    return this.scylla.enabled() ? this.scylla : this.postgres;
  }

  async upsert(doc: VideoDocument): Promise<void> {
    await this.postgres.upsert(doc);
    if (this.scylla.enabled()) {
      await this.scylla.upsert(doc);
    }
  }

  async remove(videoId: string): Promise<void> {
    await this.postgres.remove(videoId);
    if (this.scylla.enabled()) {
      await this.scylla.remove(videoId);
    }
  }

  getByIds(ids: string[]) {
    return this.active().getByIds(ids);
  }

  listByCity(cityId: string, opts: StoreListOpts) {
    return this.active().listByCity(cityId, opts);
  }

  listByAdvertiser(advertiserId: string, opts: StoreListOpts) {
    return this.active().listByAdvertiser(advertiserId, opts);
  }

  listByPropertyType(
    propertyType: string,
    opts: { limit: number; offset: number },
  ) {
    return this.active().listByPropertyType(propertyType, opts);
  }
}
