import {
  ConsoleOtpSender,
  JawalyOtpSender,
  createOtpSender,
} from './otp.sender.js';

describe('OTP sender', () => {
  const originalEnv = process.env.NODE_ENV;

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env.NODE_ENV = originalEnv;
  });

  it('createOtpSender picks 4Jawaly only when fully configured', () => {
    expect(createOtpSender({})).toBeInstanceOf(ConsoleOtpSender);
    expect(createOtpSender({ apiKey: 'k', apiSecret: 's' })).toBeInstanceOf(
      ConsoleOtpSender,
    );
    expect(
      createOtpSender({ apiKey: 'k', apiSecret: 's', sender: 'METR' }),
    ).toBeInstanceOf(JawalyOtpSender);
  });

  it('posts the SMS with basic auth and a stripped number', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ job_id: 'j1' }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    await new JawalyOtpSender('k', 's', 'METR').send('+966 512 34567', '123456');

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Basic ${Buffer.from('k:s').toString('base64')}`,
    );
    const body = JSON.parse(String(init.body));
    expect(body.messages[0]).toMatchObject({
      numbers: ['96651234567'],
      sender: 'METR',
    });
    expect(body.messages[0].text).toContain('123456');
  });

  it('falls back to console outside production on provider errors', async () => {
    process.env.NODE_ENV = 'development';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ messages: [{ err_text: 'bad sender' }] }),
      })),
    );
    await expect(
      new JawalyOtpSender('k', 's', 'METR').send('+96651234567', '1'),
    ).resolves.toBeUndefined();
  });

  it('throws in production on provider errors', async () => {
    process.env.NODE_ENV = 'production';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 500,
        json: async () => ({}),
      })),
    );
    await expect(
      new JawalyOtpSender('k', 's', 'METR').send('+96651234567', '1'),
    ).rejects.toThrow(/500/);
  });
});
