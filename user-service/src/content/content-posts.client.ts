import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** Best-effort call to content-service to unpublish advertiser listings. */
@Injectable()
export class ContentPostsClient {
  private readonly logger = new Logger(ContentPostsClient.name);

  constructor(private readonly config: ConfigService) {}

  async deactivateAdvertiserPosts(advertiserId: string): Promise<number> {
    const base = this.config.get<string>('CONTENT_SERVICE_URL')?.trim();
    const adminKey = this.config.get<string>('ADMIN_API_KEY')?.trim();
    if (!base || !adminKey) {
      this.logger.warn(
        'CONTENT_SERVICE_URL or ADMIN_API_KEY missing; skipped post unpublish',
      );
      return 0;
    }

    const url = `${base.replace(/\/$/, '')}/admin/posts/advertisers/${advertiserId}/deactivate`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'x-admin-key': adminKey,
          'content-type': 'application/json',
        },
      });
      if (!res.ok) {
        this.logger.warn(
          `Post unpublish failed for ${advertiserId}: HTTP ${res.status}`,
        );
        return 0;
      }
      const body = (await res.json()) as { deactivated?: number };
      return Number(body.deactivated ?? 0);
    } catch (err) {
      this.logger.warn(`Post unpublish error: ${String(err)}`);
      return 0;
    }
  }
}
