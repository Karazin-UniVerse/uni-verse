import crypto from 'node:crypto';
import {
  BadRequestException,
  HttpStatus,
  ValidationPipe,
  type INestApplication,
} from '@nestjs/common';
import { GUARDS_METADATA, HTTP_CODE_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { IS_PUBLIC_KEY } from '../auth/decorators/public.decorator';
import { VALIDATION_PIPE_OPTIONS } from '../constants/validation';
import { FeedTokenThrottlerGuard } from './guards/feed-token-throttler.guard';
import { ParseFeedTokenPipe } from './pipes/parse-feed-token.pipe';
import { TimetableFeedController } from './timetable-feed.controller';
import { TimetableFeedService } from './timetable-feed.service';

describe('TimetableFeedController', () => {
  let app: INestApplication;
  let controller: TimetableFeedController;

  const mockFeedService = {
    getMyScheduleEvents: jest.fn(),
    createSubscriptionToken: jest.fn(),
    rotateSubscriptionToken: jest.fn(),
    revokeSubscriptionTokens: jest.fn(),
    getIcsFeed: jest.fn(),
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 60 }])],
      controllers: [TimetableFeedController],
      providers: [{ provide: TimetableFeedService, useValue: mockFeedService }],
    }).compile();

    controller = module.get(TimetableFeedController);
    app = module.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      Object.assign(req, { user: { sub: 'user-1', roles: [] } });
      next();
    });
    app.useGlobalPipes(new ValidationPipe(VALIDATION_PIPE_OPTIONS));
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  it('delegates schedule and token lifecycle endpoints with proper status codes', async () => {
    mockFeedService.getMyScheduleEvents.mockResolvedValue([]);
    mockFeedService.createSubscriptionToken.mockResolvedValue({
      id: 'tok-1',
      userId: 'user-1',
      token: null,
    });
    mockFeedService.rotateSubscriptionToken.mockResolvedValue({
      id: 'tok-2',
      userId: 'user-1',
      token: 'def',
    });
    mockFeedService.revokeSubscriptionTokens.mockResolvedValue({ count: 1 });

    await request(app.getHttpServer()).get('/timetable/my/events').expect(200);
    await request(app.getHttpServer())
      .post('/timetable/calendar/tokens')
      .expect(200);
    await request(app.getHttpServer())
      .post('/timetable/calendar/tokens/rotate')
      .expect(201);
    await request(app.getHttpServer())
      .delete('/timetable/calendar/tokens')
      .expect(200);

    expect(
      Reflect.getMetadata(
        HTTP_CODE_METADATA,
        controller.createSubscriptionToken,
      ),
    ).toBe(HttpStatus.OK);
  });

  it('serves public ICS feed with security and caching headers and validates token pipe', async () => {
    mockFeedService.getIcsFeed.mockResolvedValue(
      'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n',
    );

    const response = await request(app.getHttpServer())
      .get('/timetable/calendar/feed/valid_token_1234567890')
      .expect(200);

    expect(response.headers['content-type']).toContain('text/calendar');
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.headers['content-disposition']).toBe(
      'inline; filename="universe-timetable.ics"',
    );

    await request(app.getHttpServer())
      .get('/timetable/calendar/feed/short')
      .expect(400);

    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      controller.getCalendarFeed,
    ) as unknown[];

    expect(guards).toContain(FeedTokenThrottlerGuard);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, controller.getCalendarFeed)).toBe(
      true,
    );
  });

  it('FeedTokenThrottlerGuard tracks by SHA-256 digest of bounded token param instead of IP', async () => {
    const guard = Object.create(
      FeedTokenThrottlerGuard.prototype,
    ) as FeedTokenThrottlerGuard & {
      getTracker: (request: Request) => Promise<string>;
    };
    const token = 'token_abc_123456';
    const expectedHash = crypto
      .createHash('sha256')
      .update(token)
      .digest('hex');
    const boundedHash = crypto
      .createHash('sha256')
      .update('a'.repeat(128))
      .digest('hex');

    await expect(
      guard.getTracker({
        params: { token },
      } as unknown as Request),
    ).resolves.toBe(expectedHash);
    await expect(
      guard.getTracker({
        params: { token: 'a'.repeat(200) },
      } as unknown as Request),
    ).resolves.toBe(boundedHash);
    await expect(
      guard.getTracker({ params: { token: '' } } as unknown as Request),
    ).resolves.toBe('anonymous');
    await expect(
      guard.getTracker({ params: {} } as unknown as Request),
    ).resolves.toBe('anonymous');
  });

  it('ParseFeedTokenPipe rejects malformed tokens and accepts valid ones', () => {
    const pipe = new ParseFeedTokenPipe();

    expect(pipe.transform('valid_Token-123456')).toBe('valid_Token-123456');
    expect(() => pipe.transform('too-short')).toThrow(BadRequestException);
    expect(() => pipe.transform('invalid$token!123456')).toThrow(
      BadRequestException,
    );
  });
});
