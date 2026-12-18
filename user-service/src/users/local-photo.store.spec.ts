import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalPhotoStore } from './local-photo.store.js';

describe('LocalPhotoStore', () => {
  let dir: string;
  let store: LocalPhotoStore;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'metr-photo-'));
    store = new LocalPhotoStore({ get: () => dir } as never);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('saves profiles/<userId><ext> and replaces other extensions', async () => {
    const jpg = await store.save('u1', Buffer.from('a'), '.jpg');
    expect(jpg).toBe('profiles/u1.jpg');
    expect(readFileSync(join(dir, jpg), 'utf8')).toBe('a');

    const png = await store.save('u1', Buffer.from('b'), '.png');
    expect(png).toBe('profiles/u1.png');
    expect(existsSync(join(dir, jpg))).toBe(false);
    expect(readFileSync(join(dir, png), 'utf8')).toBe('b');
  });

  it('remove deletes a file and ignores empty or missing paths', async () => {
    const rel = await store.save('u2', Buffer.from('x'), '.webp');
    await store.remove(rel);
    expect(existsSync(join(dir, rel))).toBe(false);
    await expect(store.remove(null)).resolves.toBeUndefined();
    await expect(store.remove('profiles/none.jpg')).resolves.toBeUndefined();
  });
});
