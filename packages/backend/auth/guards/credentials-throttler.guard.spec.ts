import type { ExecutionContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerException, ThrottlerModule } from '@nestjs/throttler';
import type { Request } from 'express';
import { CREDENTIALS_IP_THROTTLE } from '../../constants/auth';
import { CredentialsThrottlerGuard } from './credentials-throttler.guard';

type GuardInternals = {
  getTracker: (request: Request) => Promise<string>;
  generateKey: (
    context: ExecutionContext,
    tracker: string,
    throttlerName: string,
  ) => string;
};

const guard = Object.create(
  CredentialsThrottlerGuard.prototype,
) as GuardInternals;

function trackerFor(path: string, body: unknown): Promise<string> {
  return guard.getTracker({ path, body } as Request);
}

describe('CredentialsThrottlerGuard', () => {
  it('keys login attempts by normalized email', async () => {
    await expect(
      trackerFor('/auth/login', { email: '  Student@Karazin.UA ' }),
    ).resolves.toBe('student@karazin.ua');
  });

  it('keys Moodle link attempts by username and ignores an injected email', async () => {
    await expect(
      trackerFor('/auth/moodle/link', {
        username: 'Victim',
        email: 'random-per-request@example.com',
      }),
    ).resolves.toBe('victim');
  });

  it.each(['/auth/moodle/link/', '/Auth/Moodle/LINK'])(
    'treats route variant %j as Moodle link and ignores an injected email',
    async (path) => {
      await expect(
        trackerFor(path, { username: 'victim', email: 'random@example.com' }),
      ).resolves.toBe('victim');
    },
  );

  it('keeps logins made only of non-ASCII characters in separate buckets', async () => {
    const first = await trackerFor('/auth/login', { email: 'Іван' });
    const second = await trackerFor('/auth/login', { email: 'петро' });

    expect(first).toBe('іван');
    expect(second).toBe('петро');
  });

  it('keys login attempts by email and ignores an injected username', async () => {
    await expect(
      trackerFor('/auth/login', { email: 'victim', username: 'random' }),
    ).resolves.toBe('victim');
  });

  it.each(['victim!', 'vic#tim', ' VICTIM\u0000\u0000', 'victim!!', 'vic tim'])(
    'folds %j into the bucket Moodle authenticates as "victim"',
    async (spelling) => {
      await expect(
        trackerFor('/auth/login', { email: spelling }),
      ).resolves.toBe('victim');
    },
  );

  it('strips appended non-ASCII characters by default, as Moodle does', async () => {
    await expect(
      trackerFor('/auth/login', { email: 'victimжж' }),
    ).resolves.toBe('victim');
  });

  describe('with MOODLE_EXTENDED_USERNAME_CHARS=true', () => {
    const originalFlag = process.env.MOODLE_EXTENDED_USERNAME_CHARS;

    beforeEach(() => {
      process.env.MOODLE_EXTENDED_USERNAME_CHARS = 'true';
    });

    afterEach(() => {
      if (originalFlag === undefined) {
        delete process.env.MOODLE_EXTENDED_USERNAME_CHARS;
      } else {
        process.env.MOODLE_EXTENDED_USERNAME_CHARS = originalFlag;
      }
    });

    it('keeps mixed Cyrillic and ASCII logins in separate buckets', async () => {
      const first = await trackerFor('/auth/login', {
        email: ' Іван.Петренко ',
      });
      const second = await trackerFor('/auth/login', {
        email: 'олена.коваль',
      });

      expect(first).toBe('іван.петренко');
      expect(second).toBe('олена.коваль');
    });

    it('still folds case, outer whitespace and NUL variants of one login', async () => {
      await expect(
        trackerFor('/auth/login', { email: ' ІВАН\u0000.петренко ' }),
      ).resolves.toBe('іван.петренко');
    });

    it('keeps internal spaces so distinct Moodle logins stay in separate buckets', async () => {
      const spaced = await trackerFor('/auth/login', {
        email: ' ivan .petrenko ',
      });
      const compact = await trackerFor('/auth/login', {
        email: 'ivan.petrenko',
      });

      expect(spaced).toBe('ivan .petrenko');
      expect(compact).toBe('ivan.petrenko');
      expect(spaced).not.toBe(compact);
    });
  });

  it('ignores spoofable client IP headers', async () => {
    const tracker = await guard.getTracker({
      path: '/auth/login',
      body: { email: 'victim@karazin.ua' },
      headers: { 'x-forwarded-for': '1.2.3.4' },
      ip: '5.6.7.8',
    } as unknown as Request);

    expect(tracker).toBe('victim@karazin.ua');
  });

  it('caps the tracker length', async () => {
    const tracker = await trackerFor('/auth/login', {
      email: 'ж'.repeat(10_000),
    });

    expect(tracker).toHaveLength(256);
  });

  it('puts requests without a usable login into one shared bucket', async () => {
    await expect(trackerFor('/auth/login', { email: 42 })).resolves.toBe(
      'anonymous',
    );
    await expect(
      trackerFor('/auth/login', { email: ' \u0000 ' }),
    ).resolves.toBe('anonymous');
    await expect(trackerFor('/auth/login', undefined)).resolves.toBe(
      'anonymous',
    );
  });

  describe('IP bucket', () => {
    const contextFor = (request: Partial<Request>): ExecutionContext =>
      ({
        switchToHttp: () => ({ getRequest: () => request }),
      }) as unknown as ExecutionContext;

    it('keys different logins from one address into the same bucket', () => {
      const request = { ip: '203.0.113.7', headers: {} };

      expect(guard.generateKey(contextFor(request), 'first-login', 'ip')).toBe(
        guard.generateKey(contextFor(request), 'second-login', 'ip'),
      );
    });

    it('keeps different addresses in separate buckets', () => {
      expect(
        guard.generateKey(
          contextFor({ ip: '203.0.113.7', headers: {} }),
          'victim',
          'ip',
        ),
      ).not.toBe(
        guard.generateKey(
          contextFor({ ip: '203.0.113.8', headers: {} }),
          'victim',
          'ip',
        ),
      );
    });

    it('groups one IPv6 /64 into one bucket', () => {
      expect(
        guard.generateKey(
          contextFor({ ip: '2001:db8:1:2::1', headers: {} }),
          'victim',
          'ip',
        ),
      ).toBe(
        guard.generateKey(
          contextFor({ ip: '2001:db8:1:2:ffff::9', headers: {} }),
          'victim',
          'ip',
        ),
      );
    });

    it('uses CF-Connecting-IP only behind a Cloudflare edge', () => {
      const viaCloudflare = guard.generateKey(
        contextFor({
          ip: '173.245.48.10',
          headers: { 'cf-connecting-ip': '198.51.100.1' },
        }),
        'victim',
        'ip',
      );
      const spoofed = guard.generateKey(
        contextFor({
          ip: '203.0.113.7',
          headers: { 'cf-connecting-ip': '198.51.100.1' },
        }),
        'victim',
        'ip',
      );

      expect(viaCloudflare).toBe('credentials:ip:198.51.100.1');
      expect(spoofed).toBe('credentials:ip:203.0.113.7');
    });
  });

  it('shares one bucket per login across all credential routes', () => {
    const loginContext = { getHandler: () => 'login' };
    const linkContext = { getHandler: () => 'linkMoodle' };

    expect(
      guard.generateKey(
        loginContext as unknown as ExecutionContext,
        'victim',
        'default',
      ),
    ).toBe(
      guard.generateKey(
        linkContext as unknown as ExecutionContext,
        'victim',
        'default',
      ),
    );
  });
});

describe('CredentialsThrottlerGuard with both buckets', () => {
  const LOGIN_LIMIT = 2;
  const IP_LIMIT = 3;
  let realGuard: CredentialsThrottlerGuard;

  function attempt(email: string, ip: string): Promise<boolean> {
    const request = { path: '/auth/login', body: { email }, ip, headers: {} };
    const context = {
      getHandler: () => attempt,
      getClass: () => CredentialsThrottlerGuard,
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => ({ header: jest.fn() }),
      }),
    } as unknown as ExecutionContext;

    return realGuard.canActivate(context);
  }

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([
          { ttl: 60_000, limit: LOGIN_LIMIT },
          { ...CREDENTIALS_IP_THROTTLE, limit: IP_LIMIT },
        ]),
      ],
      providers: [CredentialsThrottlerGuard],
    }).compile();

    realGuard = moduleRef.get(CredentialsThrottlerGuard);
    await realGuard.onModuleInit();
  });

  it('blocks an address after the IP limit even when every login is new', async () => {
    for (let index = 0; index < IP_LIMIT; index += 1) {
      await expect(attempt(`login-${index}`, '203.0.113.7')).resolves.toBe(
        true,
      );
    }

    await expect(attempt('fresh-login', '203.0.113.7')).rejects.toBeInstanceOf(
      ThrottlerException,
    );
  });

  it('does not spend a victim login bucket from an already blocked address', async () => {
    for (let index = 0; index < IP_LIMIT; index += 1) {
      await attempt(`login-${index}`, '203.0.113.7');
    }

    for (let index = 0; index < LOGIN_LIMIT; index += 1) {
      await expect(attempt('victim', '203.0.113.7')).rejects.toBeInstanceOf(
        ThrottlerException,
      );
    }

    for (let index = 0; index < LOGIN_LIMIT; index += 1) {
      await expect(attempt('victim', '198.51.100.1')).resolves.toBe(true);
    }
  });
});
