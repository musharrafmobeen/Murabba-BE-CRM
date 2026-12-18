import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { Mock } from 'vitest';
import { AdminUsersController } from './admin/admin-users.controller.js';
import { AuthController } from './auth/auth.controller.js';
import { AuthService } from './auth/auth.service.js';
import { FollowsService } from './follows/follows.service.js';
import { HealthController } from './health/health.controller.js';
import { UsersController } from './users/users.controller.js';
import { UsersService } from './users/users.service.js';

/**
 * HTTP contract tests: controllers wired with mocked services, real guards,
 * and the same ValidationPipe options as main.ts.
 */

const ADMIN_KEY = 'test-admin-key';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const TARGET_ID = '22222222-2222-4222-8222-222222222222';
const INACTIVE_ID = '33333333-3333-4333-8333-333333333333';
const SESSION_ID = '44444444-4444-4444-8444-444444444444';

const USER = { id: USER_ID, username: 'ada', tokenVersion: 2, status: 'ACTIVE' };
const TARGET = { id: TARGET_ID, username: 'bob', tokenVersion: 0, status: 'ACTIVE' };
const INACTIVE = { ...TARGET, id: INACTIVE_ID, status: 'INACTIVE' };
const ROWS: Record<string, typeof USER> = {
  [USER_ID]: USER,
  [TARGET_ID]: TARGET,
  [INACTIVE_ID]: INACTIVE,
};

type ServiceMock = Record<string, Mock>;

/** Any method access returns a stable vi.fn resolving to `{ ok: true }`. */
function serviceMock(overrides: Record<string, Mock> = {}): ServiceMock {
  const fns = new Map<string, Mock>(Object.entries(overrides));
  return new Proxy({} as ServiceMock, {
    get(_t, prop) {
      if (typeof prop !== 'string') return undefined;
      if (prop === 'then' || prop === 'constructor') return undefined;
      if (/^(on|before)[A-Z]/.test(prop)) return undefined;
      if (!fns.has(prop)) fns.set(prop, vi.fn(async () => ({ ok: true })));
      return fns.get(prop);
    },
  });
}

describe('user-service HTTP', () => {
  let app: INestApplication;
  let token: string;
  const jwt = new JwtService({ secret: 'test-jwt-secret' });
  const auth = serviceMock();
  const follows = serviceMock();
  const users = serviceMock({
    findById: vi.fn(async (id: string) => ROWS[id] ?? null),
    isActive: vi.fn((u: { status: string }) => u.status === 'ACTIVE'),
    toPublic: vi.fn((u: { id: string; status: string }) => ({
      id: u.id,
      status: u.status,
    })),
    toDealContact: vi.fn((u: { id: string }) => ({
      available: true,
      userId: u.id,
    })),
  });
  const http = () => request(app.getHttpServer());
  const bearer = () => ({ Authorization: `Bearer ${token}` });
  const asUser = expect.objectContaining({ id: USER_ID });

  beforeAll(async () => {
    token = await jwt.signAsync({ sub: USER_ID, tokenVersion: USER.tokenVersion });

    const moduleRef = await Test.createTestingModule({
      controllers: [
        HealthController,
        AuthController,
        UsersController,
        AdminUsersController,
      ],
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: UsersService, useValue: users },
        { provide: FollowsService, useValue: follows },
        { provide: JwtService, useValue: jwt },
        {
          provide: ConfigService,
          useValue: {
            get: (k: string) => (k === 'ADMIN_API_KEY' ? ADMIN_KEY : undefined),
          },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication({ logger: false });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('GET /health', async () => {
    const res = await http().get('/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', service: 'user-service' });
  });

  describe('auth (public)', () => {
    it('signup validates phone, terms and unknown fields', async () => {
      const body = { phone: '+96651234567', username: 'ada_1', acceptedTerms: true };
      await http().post('/auth/signup').send(body).expect(201);
      expect(auth.signup).toHaveBeenCalledWith(body);

      await http()
        .post('/auth/signup')
        .send({ ...body, phone: '0512345678' })
        .expect(400);
      await http()
        .post('/auth/signup')
        .send({ phone: body.phone, username: 'ada_1' })
        .expect(400);
      await http()
        .post('/auth/signup')
        .send({ ...body, isAdvertiser: true })
        .expect(400);
      expect(auth.signup).toHaveBeenCalledTimes(1);
    });

    it('login, verify and resend', async () => {
      await http().post('/auth/login').send({ phone: '+96651234567' }).expect(201);
      expect(auth.login).toHaveBeenCalledWith({ phone: '+96651234567' });
      await http().post('/auth/login').send({}).expect(400);

      await http()
        .post('/auth/otp/verify')
        .send({ sessionId: SESSION_ID, code: '123456' })
        .expect(201);
      expect(auth.verify).toHaveBeenCalledWith(SESSION_ID, '123456');
      await http()
        .post('/auth/otp/verify')
        .send({ sessionId: SESSION_ID, code: '12345a' })
        .expect(400);
      await http()
        .post('/auth/otp/verify')
        .send({ sessionId: 'nope', code: '123456' })
        .expect(400);

      await http()
        .post('/auth/otp/resend')
        .send({ sessionId: SESSION_ID })
        .expect(201);
      expect(auth.resend).toHaveBeenCalledWith(SESSION_ID);
    });
  });

  describe('JWT-protected routes', () => {
    it.each([
      ['get', '/auth/me'],
      ['patch', '/auth/me'],
      ['post', '/auth/me/photo'],
      ['post', '/auth/logout'],
      ['get', '/auth/account'],
      ['post', '/auth/account/phone'],
      ['delete', '/auth/account'],
      ['get', '/users/search'],
      ['get', '/users/suggested'],
      ['get', `/users/${TARGET_ID}`],
      ['get', `/users/${TARGET_ID}/followers`],
      ['get', `/users/${TARGET_ID}/following`],
      ['post', `/users/${TARGET_ID}/follow`],
      ['delete', `/users/${TARGET_ID}/follow`],
      ['get', `/users/${TARGET_ID}/deal`],
    ] as const)('%s %s → 401 without a valid token', async (verb, path) => {
      await http()[verb](path).expect(401);
      await http()[verb](path).set('Authorization', 'Bearer junk').expect(401);
    });

    it('rejects stale and deactivated-user tokens', async () => {
      const stale = await jwt.signAsync({ sub: USER_ID, tokenVersion: 0 });
      await http().get('/auth/me').set('Authorization', `Bearer ${stale}`).expect(401);
      const inactive = await jwt.signAsync({ sub: INACTIVE_ID, tokenVersion: 0 });
      await http()
        .get('/auth/me')
        .set('Authorization', `Bearer ${inactive}`)
        .expect(401);
    });

    it('profile read/update validates contactVisible', async () => {
      await http().get('/auth/me').set(bearer()).expect(200);
      expect(auth.me).toHaveBeenCalledWith(asUser);

      await http()
        .patch('/auth/me')
        .set(bearer())
        .send({ city: 'Riyadh', contactVisible: false, username: 'new_name' })
        .expect(200);
      expect(auth.updateProfile).toHaveBeenCalledWith(asUser, {
        city: 'Riyadh',
        contactVisible: false,
        username: 'new_name',
      });

      await http()
        .patch('/auth/me')
        .set(bearer())
        .send({ contactVisible: 'no' })
        .expect(400);
      await http().patch('/auth/me').set(bearer()).send({ phone: '+1' }).expect(400);
      expect(auth.updateProfile).toHaveBeenCalledTimes(1);
    });

    it('uploads a profile photo as multipart', async () => {
      await http()
        .post('/auth/me/photo')
        .set(bearer())
        .attach('photo', Buffer.from('png'), {
          filename: 'p.png',
          contentType: 'image/png',
        })
        .expect(201);
      const [, file] = auth.uploadPhoto.mock.calls[0];
      expect(file).toMatchObject({ mimetype: 'image/png' });
      expect(Buffer.from(file.buffer).toString()).toBe('png');
    });

    it('account management, change phone, logout and delete', async () => {
      await http().get('/auth/account').set(bearer()).expect(200);
      expect(auth.accountManagement).toHaveBeenCalledWith(asUser);

      await http()
        .post('/auth/account/phone')
        .set(bearer())
        .send({ phone: '+96650000000' })
        .expect(201);
      expect(auth.startChangePhone).toHaveBeenCalledWith(asUser, '+96650000000');
      await http()
        .post('/auth/account/phone')
        .set(bearer())
        .send({ phone: '123' })
        .expect(400);

      await http().post('/auth/logout').set(bearer()).expect(201);
      expect(auth.logout).toHaveBeenCalledWith(asUser);

      await http().delete('/auth/account').set(bearer()).expect(200);
      expect(auth.deleteAccount).toHaveBeenCalledWith(asUser);
    });
  });

  describe('users', () => {
    it('username availability is public and validates format', async () => {
      users.findByUsername.mockResolvedValueOnce(null);
      const ok = await http().get('/users/username/available?username=ada_1').expect(200);
      expect(ok.body).toEqual({ available: true });

      users.findByUsername.mockResolvedValueOnce({ id: 'x' });
      const taken = await http()
        .get('/users/username/available?username=ada_1')
        .expect(200);
      expect(taken.body).toEqual({ available: false });

      const bad = await http().get('/users/username/available?username=a').expect(400);
      expect(bad.body.error).toBe('USERNAME_INVALID');
    });

    it('search, suggested, followers, following, follow, unfollow, profile', async () => {
      await http().get('/users/search?q=bo&limit=5').set(bearer()).expect(200);
      expect(follows.search).toHaveBeenCalledWith(asUser, 'bo', {
        limit: '5',
        offset: undefined,
      });

      await http().get('/users/suggested').set(bearer()).expect(200);
      expect(follows.suggested).toHaveBeenCalledWith(asUser, {
        limit: undefined,
        offset: undefined,
      });

      await http().get(`/users/${TARGET_ID}/followers`).set(bearer()).expect(200);
      expect(follows.followers).toHaveBeenCalledWith(TARGET_ID, asUser, {
        limit: undefined,
        offset: undefined,
      });

      await http().get(`/users/${TARGET_ID}/following`).set(bearer()).expect(200);
      expect(follows.following).toHaveBeenCalledWith(TARGET_ID, asUser, {
        limit: undefined,
        offset: undefined,
      });

      await http().post(`/users/${TARGET_ID}/follow`).set(bearer()).expect(201);
      expect(follows.follow).toHaveBeenCalledWith(asUser, TARGET_ID);

      await http().delete(`/users/${TARGET_ID}/follow`).set(bearer()).expect(200);
      expect(follows.unfollow).toHaveBeenCalledWith(asUser, TARGET_ID);

      await http().get(`/users/${TARGET_ID}`).set(bearer()).expect(200);
      expect(follows.profile).toHaveBeenCalledWith(TARGET_ID, asUser);

      await http().get('/users/not-a-uuid').set(bearer()).expect(400);
      await http().post('/users/not-a-uuid/follow').set(bearer()).expect(400);
    });

    it('deal returns contact for active users and 404 otherwise', async () => {
      const res = await http().get(`/users/${TARGET_ID}/deal`).set(bearer()).expect(200);
      expect(res.body).toEqual({ available: true, userId: TARGET_ID });
      expect(users.toDealContact).toHaveBeenCalledWith(TARGET);

      for (const id of [INACTIVE_ID, '55555555-5555-4555-8555-555555555555']) {
        const miss = await http().get(`/users/${id}/deal`).set(bearer()).expect(404);
        expect(miss.body.error).toBe('USER_NOT_FOUND');
      }
    });
  });

  describe('admin', () => {
    it('restore requires the admin key and returns the public user', async () => {
      const path = `/admin/users/${TARGET_ID}/restore`;
      const res401 = await http().post(path).send({}).expect(401);
      expect(res401.body.error).toBe('ADMIN_UNAUTHORIZED');
      await http().post(path).set(bearer()).send({}).expect(401);

      users.restore.mockResolvedValueOnce({ id: TARGET_ID, status: 'ACTIVE' });
      const res = await http()
        .post(path)
        .set('x-admin-key', ADMIN_KEY)
        .send({ username: 'bob2' })
        .expect(201);
      expect(users.restore).toHaveBeenCalledWith(TARGET_ID, { username: 'bob2' });
      expect(res.body).toEqual({
        ok: true,
        status: 'ACTIVE',
        user: { id: TARGET_ID, status: 'ACTIVE' },
      });

      await http()
        .post(path)
        .set('x-admin-key', ADMIN_KEY)
        .send({ role: 'admin' })
        .expect(400);
    });
  });
});
