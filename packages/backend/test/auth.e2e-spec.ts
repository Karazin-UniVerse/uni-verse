import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import cookieParser from 'cookie-parser';
import { AppModule } from '../app.module';
import { CREDENTIALS_THROTTLE } from '../constants/auth';
import { GetCreds } from '../utils/get-creds';
import { PrismaService } from '../prisma/prisma.service';
import { VALIDATION_PIPE_OPTIONS } from '../constants/validation';

function extractCookiePair(
  rawCookies: string[] | undefined,
  cookieName: string,
): string | undefined {
  const match = rawCookies?.find((cookie) =>
    cookie.startsWith(`${cookieName}=`),
  );

  return match?.split(';')[0];
}

describe('AuthController (HTTP Integration / E2E)', () => {
  let app: INestApplication<App>;

  const mockUsers = new Map<string, any>();

  const mockPrismaService = {
    $connect: jest.fn().mockResolvedValue(undefined),
    $disconnect: jest.fn().mockResolvedValue(undefined),
    user: {
      findMany: jest
        .fn()
        .mockImplementation(async () => Array.from(mockUsers.values())),
      findUnique: jest.fn().mockImplementation(async ({ where }) => {
        if (where.id) {
          return mockUsers.get(where.id) ?? null;
        }

        if (where.email) {
          for (const user of mockUsers.values()) {
            if (user.email === where.email) {
              return user;
            }
          }
        }

        return null;
      }),
      findFirst: jest.fn().mockImplementation(async ({ where }) => {
        for (const user of mockUsers.values()) {
          if (where.moodleId && user.moodleId === where.moodleId) {
            return user;
          }
        }

        return null;
      }),
      create: jest.fn().mockImplementation(async ({ data }) => {
        const id =
          data.id || `user-${Date.now()}-${crypto.randomUUID().slice(0, 5)}`;
        const user = {
          id,
          name: null,
          roles: ['OPPORTUNITIES_USER'],
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
          refreshToken: data.refreshToken ?? null,
        };

        mockUsers.set(id, user);

        return user;
      }),
      update: jest.fn().mockImplementation(async ({ where, data }) => {
        const existing = mockUsers.get(where.id);

        if (!existing) {
          throw Object.assign(new Error('Record not found'), { code: 'P2025' });
        }

        const updated = { ...existing, ...data, updatedAt: new Date() };

        mockUsers.set(where.id, updated);

        return updated;
      }),
      updateMany: jest.fn().mockImplementation(async ({ where, data }) => {
        const existing = mockUsers.get(where.id);

        if (!existing || existing.refreshToken !== where.refreshToken) {
          return { count: 0 };
        }

        mockUsers.set(where.id, {
          ...existing,
          ...data,
          updatedAt: new Date(),
        });

        return { count: 1 };
      }),
      delete: jest.fn().mockImplementation(async ({ where }) => {
        const existing = mockUsers.get(where.id);

        if (!existing) {
          throw Object.assign(new Error('Record not found'), { code: 'P2025' });
        }

        mockUsers.delete(where.id);

        return existing;
      }),
    },
  };

  const mockGetCreds = {
    getBaseUrl: jest.fn().mockReturnValue('https://moodle.karazin.ua'),
    getToken: jest
      .fn()
      .mockImplementation(async (email: string, password: string) => {
        if (password === 'invalid-creds') {
          throw new Error('Invalid credentials');
        }

        return `token-${email}`;
      }),
    getUserId: jest.fn().mockImplementation(async (token: string) => {
      return `moodle-id-${token.slice(0, 8)}`;
    }),
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(mockPrismaService)
      .overrideProvider(GetCreds)
      .useValue(mockGetCreds)
      .compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe(VALIDATION_PIPE_OPTIONS));

    await app.init();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  beforeEach(() => {
    mockUsers.clear();
  });

  describe('POST /auth/register', () => {
    it('should register a new user, set httpOnly accessToken & refreshToken cookies, and omit raw tokens from JSON', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          email: 'newstudent@karazin.ua',
          password: 'ValidPassword123!',
        })
        .expect(201);

      expect(res.body.access_token).toBeUndefined();
      expect(res.body.user).toEqual(
        expect.objectContaining({
          email: 'newstudent@karazin.ua',
          isLinked: true,
        }),
      );

      const cookies = res.headers['set-cookie'] as unknown as
        string[] | undefined;

      expect(
        cookies?.some(
          (cookie) =>
            cookie.startsWith('accessToken=') && cookie.includes('HttpOnly'),
        ),
      ).toBe(true);
      expect(
        cookies?.some(
          (cookie) =>
            cookie.startsWith('refreshToken=') && cookie.includes('HttpOnly'),
        ),
      ).toBe(true);
    });

    it('should reject registration when email format is invalid', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          email: 'not-an-email',
          password: 'ValidPassword123!',
        })
        .expect(400);

      expect(res.body.message).toBeDefined();
    });

    it('should reject duplicate registration for existing email', async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          email: 'duplicate@karazin.ua',
          password: 'ValidPassword123!',
        })
        .expect(201);

      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          email: 'duplicate@karazin.ua',
          password: 'ValidPassword123!',
        })
        .expect(400);

      expect(res.body.message).toContain('already exists');
    });
  });

  describe('POST /auth/login', () => {
    it('should log in existing user and set both httpOnly cookies', async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          email: 'loginuser@karazin.ua',
          password: 'ValidPassword123!',
        })
        .expect(201);

      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: 'loginuser@karazin.ua',
          password: 'ValidPassword123!',
        })
        .expect(200);

      expect(res.body.access_token).toBeUndefined();
      expect(res.body.user.email).toBe('loginuser@karazin.ua');

      const cookies = res.headers['set-cookie'] as unknown as
        string[] | undefined;

      expect(cookies?.some((cookie) => cookie.startsWith('accessToken='))).toBe(
        true,
      );
      expect(
        cookies?.some((cookie) => cookie.startsWith('refreshToken=')),
      ).toBe(true);
    });

    it('should reject login if credentials fail validation with 403', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: 'badcreds@karazin.ua',
          password: 'invalid-creds',
        })
        .expect(403);

      expect(res.status).toBe(403);
    });

    it('should reject login if payload is malformed with 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: '',
          password: '',
        })
        .expect(400);

      expect(res.status).toBe(400);
    });

    it('should throttle repeated login attempts for one account with 429', async () => {
      const attempt = (email: string) =>
        request(app.getHttpServer())
          .post('/auth/login')
          .send({ email, password: 'invalid-creds' });

      for (let index = 0; index < CREDENTIALS_THROTTLE.limit; index += 1) {
        await attempt('bruteforce-target@karazin.ua').expect(403);
      }

      await attempt('BruteForce-Target@karazin.ua').expect(429);
      await attempt('other-account@karazin.ua').expect(403);
    });
  });

  describe('GET /auth/me, POST /auth/refresh, CSRF protection, and POST /auth/logout flow', () => {
    it('should authenticate GET /auth/me via httpOnly cookie, block CSRF without header/origin, refresh, and logout', async () => {
      const registerRes = await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          email: 'sessionuser@karazin.ua',
          password: 'ValidPassword123!',
        })
        .expect(201);

      const rawCookies = registerRes.headers['set-cookie'] as unknown as
        string[] | undefined;
      const accessCookie = extractCookiePair(rawCookies, 'accessToken');
      const refreshCookie = extractCookiePair(rawCookies, 'refreshToken');

      expect(accessCookie).toBeDefined();
      expect(refreshCookie).toBeDefined();

      // GET /auth/me works with httpOnly accessToken cookie
      const meRes = await request(app.getHttpServer())
        .get('/auth/me')
        .set('Cookie', [accessCookie!])
        .expect(200);

      expect(meRes.body).toEqual(
        expect.objectContaining({
          email: 'sessionuser@karazin.ua',
          isLinked: true,
        }),
      );
      expect(meRes.body.password).toBeUndefined();
      expect(meRes.body.token).toBeUndefined();

      // Cookie-authenticated POST without X-Requested-With is blocked by CSRF guard
      await request(app.getHttpServer())
        .post('/auth/refresh')
        .set('Cookie', [refreshCookie!])
        .expect(403);

      // Cookie-authenticated POST from untrusted Origin is blocked by CSRF guard
      await request(app.getHttpServer())
        .post('/auth/refresh')
        .set('Origin', 'https://evil.example')
        .set('X-Requested-With', 'XMLHttpRequest')
        .set('Cookie', [refreshCookie!])
        .expect(403);

      // Valid CSRF header rotates both cookies
      const refreshRes = await request(app.getHttpServer())
        .post('/auth/refresh')
        .set('X-Requested-With', 'XMLHttpRequest')
        .set('Cookie', [refreshCookie!])
        .expect(200);

      expect(refreshRes.body.access_token).toBeUndefined();
      expect(refreshRes.body.user.email).toBe('sessionuser@karazin.ua');

      const rotatedCookies = refreshRes.headers['set-cookie'] as unknown as
        string[] | undefined;
      const rotatedAccessCookie = extractCookiePair(
        rotatedCookies,
        'accessToken',
      );

      expect(rotatedAccessCookie).toBeDefined();

      // Logout via rotated cookie + CSRF header clears cookies
      const logoutRes = await request(app.getHttpServer())
        .post('/auth/logout')
        .set('X-Requested-With', 'XMLHttpRequest')
        .set('Cookie', [rotatedAccessCookie!])
        .expect(200);

      expect(logoutRes.body.message).toContain('Logged out');
      const clearedCookies = logoutRes.headers['set-cookie'] as unknown as
        string[] | undefined;

      expect(
        clearedCookies?.some((cookie) => cookie.startsWith('accessToken=;')),
      ).toBe(true);
      expect(
        clearedCookies?.some((cookie) => cookie.startsWith('refreshToken=;')),
      ).toBe(true);
    });

    it('should reject refresh without cookie', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/refresh')
        .expect(401);

      expect(res.status).toBe(401);
    });

    it('should reject logout without cookie or Bearer token', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/logout')
        .expect(401);

      expect(res.status).toBe(401);
    });

    it('should revoke DB refresh token and clear cookies on logout when accessToken is expired or absent', async () => {
      const loginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: 'expiredlogout@karazin.ua',
          password: 'ValidPassword123!',
        })
        .expect(200);

      const cookies = loginRes.headers['set-cookie'] as unknown as
        string[] | undefined;
      const refreshCookie = extractCookiePair(cookies, 'refreshToken');

      expect(refreshCookie).toBeDefined();

      // Simulate >15min idle logout: accessToken is missing/expired, refreshToken is still valid
      const logoutRes = await request(app.getHttpServer())
        .post('/auth/logout')
        .set('X-Requested-With', 'XMLHttpRequest')
        .set('Cookie', ['accessToken=expired.invalid.jwt', refreshCookie!])
        .expect(200);

      expect(logoutRes.body.message).toContain('Logged out');
      const clearedCookies = logoutRes.headers['set-cookie'] as unknown as
        string[] | undefined;

      expect(
        clearedCookies?.some((cookie) => cookie.startsWith('accessToken=;')),
      ).toBe(true);
      expect(
        clearedCookies?.some((cookie) => cookie.startsWith('refreshToken=;')),
      ).toBe(true);

      // Replaying the revoked refreshToken must now be rejected
      await request(app.getHttpServer())
        .post('/auth/refresh')
        .set('X-Requested-With', 'XMLHttpRequest')
        .set('Cookie', [refreshCookie!])
        .expect(403);
    });
  });
});
