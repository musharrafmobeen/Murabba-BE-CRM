import { ContentPostsClient } from './content-posts.client.js';

describe('ContentPostsClient', () => {
  const client = (env: Record<string, string | undefined>) =>
    new ContentPostsClient({ get: (k: string) => env[k] } as never);

  afterEach(() => vi.unstubAllGlobals());

  it('skips when URL or admin key is missing', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      client({ CONTENT_SERVICE_URL: 'http://c' }).deactivateAdvertiserPosts('a1'),
    ).resolves.toBe(0);
    await expect(
      client({ ADMIN_API_KEY: 'k' }).deactivateAdvertiserPosts('a1'),
    ).resolves.toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('POSTs to the admin deactivate route with the admin key', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 201,
      json: async () => ({ deactivated: 3 }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      client({
        CONTENT_SERVICE_URL: 'http://content:3001/',
        ADMIN_API_KEY: 'k',
      }).deactivateAdvertiserPosts('a1'),
    ).resolves.toBe(3);

    expect(fetchMock).toHaveBeenCalledWith(
      'http://content:3001/admin/posts/advertisers/a1/deactivate',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'x-admin-key': 'k' }),
      }),
    );
  });

  it('returns 0 on HTTP errors or network failures', async () => {
    const env = { CONTENT_SERVICE_URL: 'http://c', ADMIN_API_KEY: 'k' };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })),
    );
    await expect(client(env).deactivateAdvertiserPosts('a1')).resolves.toBe(0);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('ECONNREFUSED');
      }),
    );
    await expect(client(env).deactivateAdvertiserPosts('a1')).resolves.toBe(0);
  });
});
