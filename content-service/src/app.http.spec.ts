import {
  HttpStatus,
  type INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import type { Mock } from 'vitest';
import { AboutService } from './about/about.service.js';
import { AdminAboutController } from './about/admin-about.controller.js';
import { AboutController } from './about/about.controller.js';
import { AuthUser } from './auth/auth-user.entity.js';
import { CommentsController } from './comments/comments.controller.js';
import { CommentsService } from './comments/comments.service.js';
import { AppError, ErrorCode } from './common/errors.js';
import { AdminContactTypeController } from './contact/admin-contact-type.controller.js';
import { ContactController } from './contact/contact.controller.js';
import { ContactService } from './contact/contact.service.js';
import { RecoveryOtpService } from './contact/recovery-otp.service.js';
import { DealController } from './deal/deal.controller.js';
import { DealService } from './deal/deal.service.js';
import { ShareController, SharePageController } from './share/share.controller.js';
import { ShareService } from './share/share.service.js';
import { HealthController } from './health/health.controller.js';
import {
  AdminHelpCategoriesController,
  AdminHelpItemsController,
  AdminHelpPagesController,
} from './help/admin-help.controller.js';
import { HelpController } from './help/help.controller.js';
import { HelpService } from './help/help.service.js';
import {
  AdminLanguagePagesController,
  AdminLanguagesController,
} from './language/admin-language.controller.js';
import { LanguageController } from './language/language.controller.js';
import { LanguageService } from './language/language.service.js';
import { AdminLegalController } from './legal/admin-legal.controller.js';
import { LegalController } from './legal/legal.controller.js';
import { LegalService } from './legal/legal.service.js';
import { LikesController } from './likes/likes.controller.js';
import { LikesService } from './likes/likes.service.js';
import { MapController } from './map/map.controller.js';
import { MapService } from './map/map.service.js';
import { AdminPostsController } from './posts/admin-posts.controller.js';
import { PostsController } from './posts/posts.controller.js';
import { PostsService } from './posts/posts.service.js';
import { AdminReportsController } from './reports/admin-reports.controller.js';
import { ReportsController } from './reports/reports.controller.js';
import { ReportsService } from './reports/reports.service.js';
import { SearchController } from './search/search.controller.js';
import { SearchService } from './search/search.service.js';
import { TimelineController } from './timeline/timeline.controller.js';
import { TimelineService } from './timeline/timeline.service.js';
import { AdminVersionController } from './version/admin-version.controller.js';
import { VersionController } from './version/version.controller.js';
import { VersionService } from './version/version.service.js';

/**
 * HTTP contract tests: every controller wired with mocked services, real
 * guards, and the same ValidationPipe options as main.ts.
 */

const ADMIN_KEY = 'test-admin-key';
const JWT_SECRET = 'test-jwt-secret';
const VIDEO_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';
const USER = {
  id: 'u1',
  username: 'ada',
  isAdvertiser: true,
  tokenVersion: 3,
  status: 'ACTIVE',
};

type ServiceMock = Record<string, Mock>;

/** Any method access returns a stable vi.fn resolving to `{ ok: true }`. */
function serviceMock(): ServiceMock {
  const fns = new Map<string, Mock>();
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

const SERVICES = [
  AboutService,
  CommentsService,
  ContactService,
  RecoveryOtpService,
  DealService,
  ShareService,
  HelpService,
  LanguageService,
  LegalService,
  LikesService,
  MapService,
  PostsService,
  ReportsService,
  SearchService,
  TimelineService,
  VersionService,
] as const;

describe('content-service HTTP', () => {
  let app: INestApplication;
  let mocks: Map<unknown, ServiceMock>;
  let token: string;
  let staleToken: string;
  const jwt = new JwtService({ secret: JWT_SECRET });
  const usersRepo = {
    findOne: vi.fn(async ({ where }: { where: { id: string } }) =>
      where.id === USER.id ? { ...USER } : null,
    ),
  };
  const svc = (cls: unknown) => mocks.get(cls)!;
  const http = () => request(app.getHttpServer());
  const bearer = () => ({ Authorization: `Bearer ${token}` });
  const admin = { 'x-admin-key': ADMIN_KEY };

  beforeAll(async () => {
    mocks = new Map(SERVICES.map((s) => [s, serviceMock()]));
    token = await jwt.signAsync({ sub: USER.id, tokenVersion: USER.tokenVersion });
    staleToken = await jwt.signAsync({ sub: USER.id, tokenVersion: 0 });

    const moduleRef = await Test.createTestingModule({
      controllers: [
        HealthController,
        AboutController,
        AdminAboutController,
        HelpController,
        AdminHelpPagesController,
        AdminHelpCategoriesController,
        AdminHelpItemsController,
        VersionController,
        AdminVersionController,
        LanguageController,
        AdminLanguagePagesController,
        AdminLanguagesController,
        LegalController,
        AdminLegalController,
        ContactController,
        AdminContactTypeController,
        SearchController,
        PostsController,
        AdminPostsController,
        CommentsController,
        LikesController,
        ReportsController,
        AdminReportsController,
        TimelineController,
        MapController,
        DealController,
        ShareController,
        SharePageController,
      ],
      providers: [
        ...SERVICES.map((s) => ({ provide: s, useValue: mocks.get(s) })),
        {
          provide: ConfigService,
          useValue: {
            get: (k: string) => (k === 'ADMIN_API_KEY' ? ADMIN_KEY : undefined),
          },
        },
        { provide: JwtService, useValue: jwt },
        { provide: getRepositoryToken(AuthUser), useValue: usersRepo },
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
    expect(res.body).toMatchObject({ status: 'ok', service: 'content-service' });
  });

  describe('public routes', () => {
    it.each([
      ['/about', AboutService, 'get'],
      ['/help', HelpService, 'get'],
      ['/version', VersionService, 'get'],
      ['/languages', LanguageService, 'get'],
      ['/terms', LegalService, 'getTerms'],
      ['/privacy', LegalService, 'getPrivacy'],
      ['/contact/types', ContactService, 'types'],
      ['/contact/captcha', ContactService, 'issueCaptcha'],
      ['/videos/report-categories', ReportsService, 'categories'],
      ['/timeline/filters', TimelineService, 'filtersMeta'],
      ['/map/filters', MapService, 'filtersMeta'],
    ])('GET %s', async (path, cls, method) => {
      const res = await http().get(path).expect(200);
      expect(res.body).toEqual({ ok: true });
      expect(svc(cls)[method]).toHaveBeenCalledTimes(1);
    });

    it('maps AppError to status + bilingual body', async () => {
      svc(AboutService).get.mockRejectedValueOnce(
        new AppError(ErrorCode.CONTENT_NOT_FOUND, HttpStatus.NOT_FOUND),
      );
      const res = await http().get('/about').expect(404);
      expect(res.body.error).toBe('CONTENT_NOT_FOUND');
      expect(res.body.message.en).toBeTruthy();
      expect(res.body.message.ar).toBeTruthy();
    });
  });

  describe('search', () => {
    it('unified, cities, tags, and video by id', async () => {
      await http().get('/search?q=ada&limit=5').expect(200);
      expect(svc(SearchService).unified).toHaveBeenCalledWith('ada', '5', undefined);

      await http().get('/search').expect(200);
      expect(svc(SearchService).unified).toHaveBeenLastCalledWith('', undefined, undefined);

      await http().get('/search/cities?q=ri').expect(200);
      expect(svc(SearchService).citiesAutocomplete).toHaveBeenCalledWith('ri', undefined);

      await http().get('/search/tags?q=po&limit=3').expect(200);
      expect(svc(SearchService).tagsSuggest).toHaveBeenCalledWith('po', '3');

      await http().get(`/search/videos/${VIDEO_ID}`).expect(200);
      expect(svc(SearchService).videoById).toHaveBeenCalledWith(VIDEO_ID);
    });

    it('routes /search/videos to filtered, advertiser, or default feeds', async () => {
      await http()
        .get('/search/videos?purpose=rent&tags=pool, garden&minPrice=10')
        .expect(200);
      expect(svc(SearchService).videosFiltered).toHaveBeenCalledWith(
        expect.objectContaining({
          purpose: 'rent',
          tags: ['pool', 'garden'],
          minPrice: '10',
        }),
      );

      await http().get('/search/videos?sort=liked').expect(200);
      expect(svc(SearchService).videosFiltered).toHaveBeenCalledTimes(2);

      await http().get('/search/videos?cityId=c1&q=garden').expect(200);
      expect(svc(SearchService).videosFiltered).toHaveBeenLastCalledWith(
        expect.objectContaining({ cityId: 'c1', q: 'garden' }),
      );

      await http().get('/search/videos?advertiserId=a1&limit=4').expect(200);
      expect(svc(SearchService).videosByAdvertiser).toHaveBeenCalledWith(
        'a1',
        undefined,
        '4',
        undefined,
      );

      await http().get('/search/videos?advertiserId=a1&type=villa').expect(200);
      expect(svc(SearchService).videosFiltered).toHaveBeenLastCalledWith(
        expect.objectContaining({ type: 'villa' }),
      );

      await http().get('/search/videos?sort=newest').expect(200);
      expect(svc(SearchService).videosByCity).toHaveBeenCalledWith(
        '',
        undefined,
        undefined,
        undefined,
      );
    });
  });

  describe('admin routes', () => {
    const adminGets = [
      '/admin/about',
      '/admin/help-pages',
      '/admin/help-categories',
      '/admin/help-items',
      '/admin/versions',
      '/admin/language-pages',
      '/admin/languages',
      '/admin/legal',
      '/admin/contact-types',
      '/admin/video-reports',
    ];

    it.each(adminGets)('GET %s requires the admin key', async (path) => {
      const res = await http().get(path).expect(401);
      expect(res.body.error).toBe('ADMIN_UNAUTHORIZED');
      await http().get(path).set('x-admin-key', 'wrong').expect(401);
      await http().get(path).set(admin).expect(200);
      await http()
        .get(path)
        .set('Authorization', `Bearer ${ADMIN_KEY}`)
        .expect(200);
    });

    it('rejects a user JWT on admin routes', async () => {
      await http().get('/admin/legal').set(bearer()).expect(401);
    });

    it('deactivates an advertiser', async () => {
      await http().post('/admin/posts/advertisers/a1/deactivate').expect(401);
      await http()
        .post('/admin/posts/advertisers/a1/deactivate')
        .set(admin)
        .expect(201);
      expect(svc(PostsService).deactivateByAdvertiser).toHaveBeenCalledWith('a1');
    });

    it('legal CRUD validates ids and bodies', async () => {
      const locale = { menuLabel: 'Terms', title: 'Terms', body: 'Text' };

      await http()
        .post('/admin/legal')
        .set(admin)
        .send({ kind: 'TERMS', en: locale, ar: locale })
        .expect(201);
      expect(svc(LegalService).create).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'TERMS', en: locale }),
      );

      await http()
        .post('/admin/legal')
        .set(admin)
        .send({ kind: 'TERMS', en: { ...locale, title: '' }, ar: locale })
        .expect(400);
      await http()
        .post('/admin/legal')
        .set(admin)
        .send({ kind: 'COOKIES', en: locale, ar: locale })
        .expect(400);
      await http()
        .post('/admin/legal')
        .set(admin)
        .send({ kind: 'TERMS', en: locale })
        .expect(400);
      await http()
        .post('/admin/legal')
        .set(admin)
        .send({ kind: 'TERMS', en: locale, ar: locale, extra: 1 })
        .expect(400);
      expect(svc(LegalService).create).toHaveBeenCalledTimes(1);

      await http()
        .patch(`/admin/legal/${VIDEO_ID}`)
        .set(admin)
        .send({ isActive: true })
        .expect(200);
      expect(svc(LegalService).update).toHaveBeenCalledWith(VIDEO_ID, {
        isActive: true,
      });

      await http().delete(`/admin/legal/${VIDEO_ID}`).set(admin).expect(200);
      expect(svc(LegalService).remove).toHaveBeenCalledWith(VIDEO_ID);
      await http().delete('/admin/legal/not-a-uuid').set(admin).expect(400);
      await http().get(`/admin/legal/${VIDEO_ID}`).set(admin).expect(200);
      expect(svc(LegalService).getById).toHaveBeenCalledWith(VIDEO_ID);
    });

    it.each([
      ['/admin/about', AboutService, 'getById', 'remove'],
      ['/admin/versions', VersionService, 'getById', 'remove'],
      ['/admin/help-pages', HelpService, 'getPage', 'removePage'],
      ['/admin/help-categories', HelpService, 'getCategory', 'removeCategory'],
      ['/admin/help-items', HelpService, 'getItem', 'removeItem'],
      ['/admin/language-pages', LanguageService, 'getPage', 'removePage'],
      ['/admin/languages', LanguageService, 'getLanguage', 'removeLanguage'],
      ['/admin/contact-types', ContactService, 'getType', 'removeType'],
    ])('%s/:id get + delete', async (base, cls, getter, remover) => {
      await http().get(`${base}/${VIDEO_ID}`).set(admin).expect(200);
      expect(svc(cls)[getter]).toHaveBeenCalledWith(VIDEO_ID);
      await http().delete(`${base}/${VIDEO_ID}`).set(admin).expect(200);
      expect(svc(cls)[remover]).toHaveBeenCalledWith(VIDEO_ID);
      await http().get(`${base}/nope`).set(admin).expect(400);
    });

    it.each([
      '/admin/about',
      '/admin/versions',
      '/admin/help-pages',
      '/admin/help-categories',
      '/admin/help-items',
      '/admin/language-pages',
      '/admin/languages',
      '/admin/contact-types',
    ])('POST %s rejects an empty body', async (path) => {
      await http().post(path).set(admin).send({}).expect(400);
    });
  });

  describe('JWT-protected routes', () => {
    it.each([
      ['post', '/posts'],
      ['get', '/posts/me'],
      ['get', `/posts/${VIDEO_ID}`],
      ['post', `/posts/${VIDEO_ID}/publish`],
      ['get', '/videos/liked'],
      ['get', '/videos/reports/me'],
      ['post', `/videos/${VIDEO_ID}/likes`],
      ['delete', `/videos/${VIDEO_ID}/likes`],
      ['put', `/videos/${VIDEO_ID}/likes/toggle`],
      ['post', `/videos/${VIDEO_ID}/comments`],
      ['delete', `/videos/${VIDEO_ID}/comments/${OTHER_ID}`],
      ['put', `/videos/${VIDEO_ID}/comments/${OTHER_ID}/reactions`],
      ['delete', `/videos/${VIDEO_ID}/comments/${OTHER_ID}/reactions`],
      ['post', `/videos/${VIDEO_ID}/reports`],
    ] as const)('%s %s → 401 without or with a stale token', async (verb, path) => {
      await http()[verb](path).expect(401);
      await http()[verb](path).set('Authorization', 'Bearer junk').expect(401);
      await http()
        .get('/posts/me')
        .set('Authorization', `Bearer ${staleToken}`)
        .expect(401);
    });

    it('passes the authenticated user to services', async () => {
      await http().post('/posts').set(bearer()).expect(201);
      expect(svc(PostsService).create).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'u1' }),
      );

      await http().get('/videos/liked?limit=5').set(bearer()).expect(200);
      expect(svc(LikesService).listMine).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'u1' }),
        { limit: '5', offset: undefined },
      );

      await http().put(`/videos/${VIDEO_ID}/likes/toggle`).set(bearer()).expect(200);
      expect(svc(LikesService).toggle).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'u1' }),
        VIDEO_ID,
      );

      await http().get('/videos/reports/me').set(bearer()).expect(200);
      expect(svc(ReportsService).listMine).toHaveBeenCalled();
    });

    it('validates post updates and transforms numeric fields', async () => {
      await http()
        .patch(`/posts/${VIDEO_ID}`)
        .set(bearer())
        .send({ price: '1500', description: '  Nice  ' })
        .expect(200);
      expect(svc(PostsService).update).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'u1' }),
        VIDEO_ID,
        { price: 1500, description: 'Nice' },
      );

      await http()
        .patch(`/posts/${VIDEO_ID}`)
        .set(bearer())
        .send({ hacked: true })
        .expect(400);
      await http()
        .patch(`/posts/${VIDEO_ID}`)
        .set(bearer())
        .send({ price: -1 })
        .expect(400);
      await http().patch('/posts/not-a-uuid').set(bearer()).send({}).expect(400);
      expect(svc(PostsService).update).toHaveBeenCalledTimes(1);
    });

    it('trims tags and validates license payloads', async () => {
      await http()
        .patch(`/posts/${VIDEO_ID}/tags`)
        .set(bearer())
        .send({ tags: [' pool ', '', 'garden'] })
        .expect(200);
      expect(svc(PostsService).setTags).toHaveBeenCalledWith(
        expect.anything(),
        VIDEO_ID,
        ['pool', 'garden'],
      );

      await http()
        .post(`/posts/${VIDEO_ID}/license/validate`)
        .set(bearer())
        .send({ licenseNumber: '123', licenseIdType: 'PASSPORT' })
        .expect(400);
      await http()
        .post(`/posts/${VIDEO_ID}/license/validate`)
        .set(bearer())
        .send({ licenseNumber: '123', licenseIdType: 'NATIONAL_ID' })
        .expect(201);
    });

    it('accepts multipart media uploads', async () => {
      await http()
        .post(`/posts/${VIDEO_ID}/media`)
        .set(bearer())
        .attach('file', Buffer.from('img'), {
          filename: 'a.jpg',
          contentType: 'image/jpeg',
        })
        .expect(201);
      const [, id, file] = svc(PostsService).addMedia.mock.calls[0];
      expect(id).toBe(VIDEO_ID);
      expect(file).toMatchObject({ originalname: 'a.jpg', mimetype: 'image/jpeg' });
      expect(Buffer.from(file.buffer).toString()).toBe('img');

      await http()
        .delete(`/posts/${VIDEO_ID}/media/${OTHER_ID}`)
        .set(bearer())
        .expect(200);
      expect(svc(PostsService).removeMedia).toHaveBeenCalledWith(
        expect.anything(),
        VIDEO_ID,
        OTHER_ID,
      );
    });

    it('validates comments and reactions', async () => {
      await http()
        .post(`/videos/${VIDEO_ID}/comments`)
        .set(bearer())
        .send({ body: 'hi', parentId: OTHER_ID })
        .expect(201);
      await http()
        .post(`/videos/${VIDEO_ID}/comments`)
        .set(bearer())
        .send({})
        .expect(400);
      await http()
        .post(`/videos/${VIDEO_ID}/comments`)
        .set(bearer())
        .send({ body: 'hi', parentId: 'x' })
        .expect(400);
      expect(svc(CommentsService).create).toHaveBeenCalledTimes(1);

      await http()
        .put(`/videos/${VIDEO_ID}/comments/${OTHER_ID}/reactions`)
        .set(bearer())
        .send({ type: 'LOVE' })
        .expect(200);
      await http()
        .put(`/videos/${VIDEO_ID}/comments/${OTHER_ID}/reactions`)
        .set(bearer())
        .send({ type: 'ANGRY' })
        .expect(400);
      expect(svc(CommentsService).setReaction).toHaveBeenCalledTimes(1);
    });

    it('reports pass category, client ip and user agent', async () => {
      await http()
        .post(`/videos/${VIDEO_ID}/reports`)
        .set(bearer())
        .set('x-forwarded-for', '1.2.3.4, 10.0.0.1')
        .set('user-agent', 'metr-test')
        .send({ category: 'FRAUD_SCAM' })
        .expect(201);
      expect(svc(ReportsService).create).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'u1' }),
        VIDEO_ID,
        { category: 'FRAUD_SCAM' },
        { ip: '1.2.3.4', userAgent: 'metr-test' },
      );

      await http()
        .post(`/videos/${VIDEO_ID}/reports`)
        .set(bearer())
        .send({ category: 'BORING' })
        .expect(400);
    });
  });

  describe('optional-auth routes', () => {
    it('likes status and comments list fill viewer only with a valid token', async () => {
      await http().get(`/videos/${VIDEO_ID}/likes`).expect(200);
      expect(svc(LikesService).status).toHaveBeenLastCalledWith(VIDEO_ID, undefined);

      await http()
        .get(`/videos/${VIDEO_ID}/likes`)
        .set('Authorization', 'Bearer junk')
        .expect(200);
      expect(svc(LikesService).status).toHaveBeenLastCalledWith(VIDEO_ID, undefined);

      await http().get(`/videos/${VIDEO_ID}/likes`).set(bearer()).expect(200);
      expect(svc(LikesService).status).toHaveBeenLastCalledWith(VIDEO_ID, 'u1');

      await http()
        .get(`/videos/${VIDEO_ID}/comments?limit=10`)
        .set(bearer())
        .expect(200);
      expect(svc(CommentsService).list).toHaveBeenCalledWith(VIDEO_ID, {
        limit: '10',
        offset: undefined,
        viewerId: 'u1',
      });

      await http().get('/videos/not-a-uuid/comments').expect(400);
    });

    it('timeline tabs pass guest or user and forced tab', async () => {
      await http().get('/timeline?purpose=RENT&type=villa').expect(200);
      expect(svc(TimelineService).feed).toHaveBeenLastCalledWith(
        undefined,
        expect.objectContaining({ purpose: 'RENT', type: 'villa' }),
      );

      await http().get('/timeline/public').set(bearer()).expect(200);
      expect(svc(TimelineService).feed).toHaveBeenLastCalledWith(
        expect.objectContaining({ id: 'u1' }),
        expect.objectContaining({ tab: 'public' }),
      );

      await http().get('/timeline/following').set(bearer()).expect(200);
      expect(svc(TimelineService).feed).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({ tab: 'following' }),
      );
    });
  });

  describe('map', () => {
    it('passes viewport and cell queries through', async () => {
      await http()
        .get('/map/activity?minLat=24&maxLat=25&minLng=46&maxLng=47')
        .expect(200);
      expect(svc(MapService).activity).toHaveBeenCalledWith(
        expect.objectContaining({
          minLat: '24',
          maxLat: '25',
          minLng: '46',
          maxLng: '47',
        }),
      );

      await http()
        .get('/map/hotspots?minLat=24&maxLat=25&minLng=46&maxLng=47&purpose=BUY')
        .expect(200);
      expect(svc(MapService).hotspots).toHaveBeenCalledWith(
        expect.objectContaining({
          minLat: '24',
          maxLat: '25',
          minLng: '46',
          maxLng: '47',
          purpose: 'BUY',
        }),
      );

      await http().get('/map/videos?lat=24.7&lng=46.6&limit=5').expect(200);
      expect(svc(MapService).videos).toHaveBeenCalledWith(
        expect.objectContaining({ lat: '24.7', lng: '46.6', limit: '5' }),
      );
    });
  });

  describe('deal', () => {
    it('guest and invalid token get bilingual DEAL_LOGIN_REQUIRED', async () => {
      for (const headers of [{}, { Authorization: 'Bearer junk' }]) {
        const res = await http()
          .get(`/videos/${VIDEO_ID}/deal`)
          .set(headers)
          .expect(401);
        expect(res.body.error).toBe('DEAL_LOGIN_REQUIRED');
        expect(res.body.message.ar).toBeTruthy();
      }
      expect(svc(DealService).forVideo).not.toHaveBeenCalled();
    });

    it('logged-in user gets the poster contact', async () => {
      await http().get(`/videos/${VIDEO_ID}/deal`).set(bearer()).expect(200);
      expect(svc(DealService).forVideo).toHaveBeenCalledWith(
        VIDEO_ID,
        expect.objectContaining({ id: 'u1' }),
      );
      await http().get('/videos/bad/deal').set(bearer()).expect(400);
    });
  });

  describe('share', () => {
    it('lets guests load and record a share', async () => {
      await http().get(`/videos/${VIDEO_ID}/share`).expect(200);
      expect(svc(ShareService).payload).toHaveBeenCalledWith(VIDEO_ID);

      await http()
        .post(`/videos/${VIDEO_ID}/share`)
        .send({ deviceId: 'device-01' })
        .expect(201);
      expect(svc(ShareService).record).toHaveBeenCalledWith(
        VIDEO_ID,
        expect.objectContaining({ deviceId: 'device-01' }),
      );
      await http().get('/videos/bad/share').expect(400);
    });

    it('passes the logged-in user when recording a share', async () => {
      await http()
        .post(`/videos/${VIDEO_ID}/share`)
        .set(bearer())
        .send({})
        .expect(201);
      expect(svc(ShareService).record).toHaveBeenCalledWith(
        VIDEO_ID,
        expect.objectContaining({
          user: expect.objectContaining({ id: 'u1' }),
        }),
      );
    });

    it('serves the public share page', async () => {
      svc(ShareService).pageHtml.mockResolvedValueOnce('<html>ok</html>');
      const res = await http().get(`/video/${VIDEO_ID}`).expect(200);
      expect(res.text).toContain('<html>ok</html>');
      expect(svc(ShareService).pageHtml).toHaveBeenCalledWith(VIDEO_ID);
    });
  });

  describe('contact', () => {
    const body = {
      type: 'GENERAL',
      message: 'Hello there',
      acceptedPrivacy: true,
      email: 'a@b.co',
      captchaId: 'c',
      captchaAnswer: '4',
    };

    it('guest and logged-in submissions reach the service', async () => {
      await http().post('/contact').send(body).expect(201);
      expect(svc(ContactService).create).toHaveBeenLastCalledWith(body, undefined);

      await http().post('/contact').set(bearer()).send(body).expect(201);
      expect(svc(ContactService).create).toHaveBeenLastCalledWith(
        body,
        expect.objectContaining({ id: 'u1' }),
      );
    });

    it('rejects malformed submissions', async () => {
      await http()
        .post('/contact')
        .send({ ...body, acceptedPrivacy: undefined })
        .expect(400);
      await http()
        .post('/contact')
        .send({ ...body, sessionId: 'nope' })
        .expect(400);
      await http()
        .post('/contact')
        .send({ ...body, unknown: 1 })
        .expect(400);
      expect(svc(ContactService).create).not.toHaveBeenCalled();
    });

    it('recovery OTP endpoints validate phone, session and code', async () => {
      await http()
        .post('/contact/recovery/otp/start')
        .send({ phone: '+96651234567' })
        .expect(201);
      expect(svc(RecoveryOtpService).start).toHaveBeenCalledWith('+96651234567');
      await http()
        .post('/contact/recovery/otp/start')
        .send({ phone: '0512' })
        .expect(400);

      await http()
        .post('/contact/recovery/otp/verify')
        .send({ sessionId: VIDEO_ID, code: '123456' })
        .expect(201);
      expect(svc(RecoveryOtpService).verify).toHaveBeenCalledWith(
        VIDEO_ID,
        '123456',
      );
      await http()
        .post('/contact/recovery/otp/verify')
        .send({ sessionId: VIDEO_ID, code: '12' })
        .expect(400);

      await http()
        .post('/contact/recovery/otp/resend')
        .send({ sessionId: VIDEO_ID })
        .expect(201);
      expect(svc(RecoveryOtpService).resend).toHaveBeenCalledWith(VIDEO_ID);
      await http()
        .post('/contact/recovery/otp/resend')
        .send({ sessionId: 'x' })
        .expect(400);
    });
  });
});
