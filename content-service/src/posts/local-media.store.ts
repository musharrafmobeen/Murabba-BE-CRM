import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';

@Injectable()
export class LocalMediaStore {
  constructor(private readonly config: ConfigService) {}

  root(): string {
    return this.config.get<string>('UPLOAD_DIR') || join(process.cwd(), 'uploads');
  }

  async save(
    postId: string,
    folder: 'media' | 'files',
    buffer: Buffer,
    ext: string,
  ): Promise<string> {
    const dir = join(this.root(), 'posts', postId, folder);
    await mkdir(dir, { recursive: true });
    const relative = `posts/${postId}/${folder}/${randomUUID()}${ext}`;
    await writeFile(join(this.root(), relative), buffer);
    return relative;
  }

  async remove(relativePath: string | null | undefined): Promise<void> {
    if (!relativePath) {
      return;
    }
    await unlink(join(this.root(), relativePath)).catch(() => undefined);
  }
}
