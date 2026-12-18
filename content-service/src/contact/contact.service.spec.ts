import { HttpStatus } from '@nestjs/common';
import { ContactService } from './contact.service.js';
import { ErrorCode } from '../common/errors.js';
import { hashOtp } from '../common/utils.js';

describe('ContactService', () => {
  const submissions = {
    count: vi.fn(),
    create: vi.fn((data) => data),
    save: vi.fn(async (row) => ({ id: 'ticket-1', ...row })),
  };

  const typesRepo = {
    find: vi.fn(),
    findOneBy: vi.fn(),
    create: vi.fn((data) => ({ id: 'type-1', ...data })),
    save: vi.fn(async (row) => row),
    remove: vi.fn(),
  };

  const recoveryOtp = {
    consumeVerified: vi.fn(),
  };

  const captcha = {
    issue: vi.fn(() => ({
      captchaId: 'tok',
      question: { en: 'What is 1 + 2?', ar: '؟' },
      expiresAt: new Date().toISOString(),
    })),
    verify: vi.fn(),
  };

  const service = new ContactService(
    submissions as never,
    typesRepo as never,
    recoveryOtp as never,
    captcha as never,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    submissions.count.mockResolvedValue(0);
    typesRepo.findOneBy.mockImplementation(async (where: { code?: string }) =>
      where.code ? { id: 'type-1', code: where.code } : null,
    );
    typesRepo.find.mockResolvedValue([
      { code: 'FEEDBACK', labelEn: 'Feedback', labelAr: 'ملاحظات', sortOrder: 0 },
      { code: 'BUG_REPORT', labelEn: 'Bug Report', labelAr: 'بلاغ عن خلل', sortOrder: 1 },
      {
        code: 'FEATURE_REQUEST',
        labelEn: 'Feature Request',
        labelAr: 'طلب ميزة',
        sortOrder: 2,
      },
      {
        code: 'ACCOUNT_ISSUE',
        labelEn: 'Account Issue',
        labelAr: 'مشكلة في الحساب',
        sortOrder: 3,
      },
      { code: 'OTHER', labelEn: 'Other', labelAr: 'أخرى', sortOrder: 4 },
      {
        code: 'ACCOUNT_RECOVERY',
        labelEn: 'Account Recovery',
        labelAr: 'استرجاع الحساب',
        sortOrder: 5,
      },
    ]);
    recoveryOtp.consumeVerified.mockResolvedValue({ id: 'otp-1' });
  });

  const valid = {
    phone: '+96651234567',
    email: 'user@example.com',
    title: 'Cannot login',
    type: 'ACCOUNT_ISSUE',
    message: 'I cannot sign in with my phone number today.',
    acceptedPrivacy: true,
    captchaId: 'tok',
    captchaAnswer: '3',
  };

  it('stores a valid guest submission with captcha', async () => {
    const result = await service.create(valid);

    expect(result.id).toBe('ticket-1');
    expect(result.message.en).toContain('Thank you');
    expect(captcha.verify).toHaveBeenCalledWith('tok', '3');
    expect(submissions.save).toHaveBeenCalledWith(
      expect.objectContaining({ userId: null }),
    );
  });

  it('skips captcha and stores userId when logged in', async () => {
    await service.create(
      { ...valid, name: 'Ada', captchaId: undefined, captchaAnswer: undefined },
      { id: 'user-9' } as never,
    );
    expect(captcha.verify).not.toHaveBeenCalled();
    expect(submissions.save).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-9',
        name: 'Ada',
      }),
    );
  });

  it('requires phone or email', async () => {
    await expect(
      service.create({ ...valid, phone: '', email: '' }),
    ).rejects.toMatchObject({
      status: HttpStatus.BAD_REQUEST,
      response: { error: ErrorCode.CONTACT_PHONE_OR_EMAIL_REQUIRED },
    });
  });

  it('allows email only', async () => {
    await expect(
      service.create({ ...valid, phone: undefined }),
    ).resolves.toMatchObject({ id: 'ticket-1' });
  });

  it('rejects a short message', async () => {
    await expect(
      service.create({ ...valid, message: 'Too short' }),
    ).rejects.toMatchObject({
      response: { error: ErrorCode.MESSAGE_TOO_SHORT },
    });
  });

  it('requires privacy consent', async () => {
    await expect(
      service.create({ ...valid, acceptedPrivacy: false }),
    ).rejects.toMatchObject({
      response: { error: ErrorCode.PRIVACY_REQUIRED },
    });
  });

  it('rate limits repeat submissions', async () => {
    submissions.count.mockResolvedValue(3);

    await expect(service.create(valid)).rejects.toMatchObject({
      status: HttpStatus.TOO_MANY_REQUESTS,
      response: { error: ErrorCode.CONTACT_RATE_LIMITED },
    });
  });

  it('returns bilingual type labels from the table', async () => {
    const { types } = await service.types();
    expect(types).toHaveLength(6);
    expect(types[5]).toEqual({
      value: 'ACCOUNT_RECOVERY',
      label: { en: 'Account Recovery', ar: 'استرجاع الحساب' },
    });
  });

  it('creates a contact type', async () => {
    const row = await service.createType({
      code: 'billing',
      labelEn: 'Billing',
      labelAr: 'الفوترة',
    });
    expect(row.code).toBe('BILLING');
    expect(typesRepo.save).toHaveBeenCalled();
  });

  it('submits account recovery after OTP consume without captcha', async () => {
    const result = await service.create({
      type: 'ACCOUNT_RECOVERY',
      phone: '+96651234567',
      message: 'I deleted my account by mistake and want it back.',
      acceptedPrivacy: true,
      sessionId: '3fa85f64-5717-4562-b3fc-2c963f66afa6',
    });

    expect(result.id).toBe('ticket-1');
    expect(captcha.verify).not.toHaveBeenCalled();
    expect(recoveryOtp.consumeVerified).toHaveBeenCalledWith(
      '3fa85f64-5717-4562-b3fc-2c963f66afa6',
      '+96651234567',
    );
    expect(submissions.save).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'ACCOUNT_RECOVERY',
        title: 'Account Recovery',
        phone: '+96651234567',
      }),
    );
  });

  it('does not consume recovery OTP when the message is too short', async () => {
    await expect(
      service.create({
        type: 'ACCOUNT_RECOVERY',
        phone: '+96651234567',
        message: 'Too short',
        acceptedPrivacy: true,
        sessionId: '3fa85f64-5717-4562-b3fc-2c963f66afa6',
      }),
    ).rejects.toMatchObject({
      response: { error: ErrorCode.MESSAGE_TOO_SHORT },
    });
    expect(recoveryOtp.consumeVerified).not.toHaveBeenCalled();
  });

  it('requires phone for account recovery', async () => {
    await expect(
      service.create({
        type: 'ACCOUNT_RECOVERY',
        message: 'I deleted my account by mistake and want it back.',
        acceptedPrivacy: true,
        sessionId: '3fa85f64-5717-4562-b3fc-2c963f66afa6',
      }),
    ).rejects.toMatchObject({
      response: { error: ErrorCode.CONTACT_PHONE_REQUIRED },
    });
  });

  it('issues captcha challenge', () => {
    const issued = service.issueCaptcha();
    expect(issued.captchaId).toBe('tok');
    expect(captcha.issue).toHaveBeenCalled();
  });
});

describe('RecoveryOtpService', () => {
  it('hashes OTP deterministically for matching', () => {
    const secret = 'test-secret';
    expect(hashOtp('123456', secret)).toBe(hashOtp('123456', secret));
    expect(hashOtp('123456', secret)).not.toBe(hashOtp('000000', secret));
  });
});
