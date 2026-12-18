import { Injectable, Logger } from '@nestjs/common';
import { ElasticsearchVideoIndex } from './elasticsearch-video-index.js';
import { PostgresVideoIndex } from './postgres-video-index.js';
import type { VideoDocument } from './video-document.js';
import type { VideoIndex } from './video-index.js';

@Injectable()
export class CompositeVideoIndex implements VideoIndex {
  private readonly logger = new Logger(CompositeVideoIndex.name);

  constructor(
    private readonly elastic: ElasticsearchVideoIndex,
    private readonly postgres: PostgresVideoIndex,
  ) {}

  async upsert(doc: VideoDocument): Promise<void> {
    await this.postgres.upsert(doc);
    if (this.elastic.enabled()) {
      try {
        await this.elastic.upsert(doc);
      } catch (err) {
        this.logger.warn(`ES upsert failed: ${String(err)}`);
      }
    }
  }

  async remove(videoId: string): Promise<void> {
    await this.postgres.remove(videoId);
    if (this.elastic.enabled()) {
      try {
        await this.elastic.remove(videoId);
      } catch (err) {
        this.logger.warn(`ES remove failed: ${String(err)}`);
      }
    }
  }
}
