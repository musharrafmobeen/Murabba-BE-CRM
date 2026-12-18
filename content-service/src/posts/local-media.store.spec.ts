import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalMediaStore } from './local-media.store.js';

describe('LocalMediaStore', () => {
  let dir: string;
  let store: LocalMediaStore;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'metr-media-'));
    store = new LocalMediaStore({ get: () => dir } as never);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('saves under posts/<id>/<folder> and removes the file', async () => {
    const rel = await store.save('p1', 'media', Buffer.from('hi'), '.jpg');
    expect(rel).toMatch(/^posts\/p1\/media\/[0-9a-f-]+\.jpg$/);
    expect(readFileSync(join(dir, rel), 'utf8')).toBe('hi');

    await store.remove(rel);
    expect(existsSync(join(dir, rel))).toBe(false);
  });

  it('remove ignores empty or missing paths', async () => {
    await expect(store.remove(null)).resolves.toBeUndefined();
    await expect(store.remove('posts/none.jpg')).resolves.toBeUndefined();
  });

  it('defaults root to ./uploads when UPLOAD_DIR is unset', () => {
    const fallback = new LocalMediaStore({ get: () => undefined } as never);
    expect(fallback.root()).toBe(join(process.cwd(), 'uploads'));
  });
});
