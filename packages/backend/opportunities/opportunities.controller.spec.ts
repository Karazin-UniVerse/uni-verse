import {
  ForbiddenException,
  INestApplication,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import type { Response } from 'express';
import request from 'supertest';
import type { App } from 'supertest/types';
import { OpportunityStatus } from '@universe/database';
import { AppModule } from '../app.module';
import { PrismaService } from '../prisma/prisma.service';
import { OpportunitiesController } from './opportunities.controller';
import { OpportunitiesService } from './opportunities.service';

const CACHE_CONTROL_HEADER = 'Cache-Control';
const PRIVATE_CACHE_CONTROL = 'private, no-cache, no-store, must-revalidate';

function createMockResponse(): Response {
  return { setHeader: jest.fn() } as unknown as Response;
}

describe('OpportunitiesController', () => {
  let controller: OpportunitiesController;
  let service: OpportunitiesService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [OpportunitiesController],
      providers: [
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn(),
          },
        },
        {
          provide: OpportunitiesService,
          useValue: {
            getFavorites: jest.fn(),
            addFavorite: jest.fn(),
            removeFavorite: jest.fn(),
            create: jest.fn(),
            findAll: jest.fn(),
            getDetails: jest.fn(),
            update: jest.fn(),
            delete: jest.fn(),
            changeStatus: jest.fn(),
            changeLifecycleState: jest.fn(),
            getOpportunityApplications: jest.fn(),
            updateApplicationStatus: jest.fn(),
            apply: jest.fn(),
            withdrawApplication: jest.fn(),
            getMyApplications: jest.fn(),
            getMyOpportunities: jest.fn(),
            moderate: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get<OpportunitiesController>(OpportunitiesController);
    service = module.get<OpportunitiesService>(OpportunitiesService);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('getFavorites', () => {
    it('throws ForbiddenException when userId is empty', () => {
      expect(() => controller.getFavorites('')).toThrow(ForbiddenException);
    });

    it('delegates when res is omitted', async () => {
      (service.getFavorites as jest.Mock).mockResolvedValue([]);

      await expect(controller.getFavorites('user1')).resolves.toEqual([]);
      expect(service.getFavorites).toHaveBeenCalledWith('user1');
    });

    it('sets private Cache-Control header', async () => {
      const mockRes = createMockResponse();

      (service.getFavorites as jest.Mock).mockResolvedValue([{ id: 'opp1' }]);

      await expect(controller.getFavorites('user1', mockRes)).resolves.toEqual([
        { id: 'opp1' },
      ]);
      expect(service.getFavorites).toHaveBeenCalledWith('user1');
      expect(mockRes.setHeader).toHaveBeenCalledWith(
        CACHE_CONTROL_HEADER,
        PRIVATE_CACHE_CONTROL,
      );
    });
  });

  describe('addFavorite', () => {
    it('throws ForbiddenException when userId is empty', () => {
      expect(() => controller.addFavorite('', 'opp1')).toThrow(
        ForbiddenException,
      );
    });

    it('delegates to service.addFavorite', async () => {
      (service.addFavorite as jest.Mock).mockResolvedValue({ saved: true });

      await expect(controller.addFavorite('user1', 'opp1')).resolves.toEqual({
        saved: true,
      });
      expect(service.addFavorite).toHaveBeenCalledWith('user1', 'opp1');
    });
  });

  describe('removeFavorite', () => {
    it('throws ForbiddenException when userId is empty', () => {
      expect(() => controller.removeFavorite('', 'opp1')).toThrow(
        ForbiddenException,
      );
    });

    it('delegates to service.removeFavorite', async () => {
      (service.removeFavorite as jest.Mock).mockResolvedValue({ saved: false });

      await expect(controller.removeFavorite('user1', 'opp1')).resolves.toEqual(
        {
          saved: false,
        },
      );
      expect(service.removeFavorite).toHaveBeenCalledWith('user1', 'opp1');
    });
  });

  describe('create', () => {
    it('throws ForbiddenException when userId is empty', () => {
      expect(() => controller.create('', {} as any)).toThrow(
        ForbiddenException,
      );
    });

    it('delegates to service.create', async () => {
      await controller.create('user1', {} as any);
      expect(service.create).toHaveBeenCalledWith('user1', {});
    });
  });

  describe('findAll', () => {
    it('delegates to service.findAll', async () => {
      await controller.findAll('user1', {});
      expect(service.findAll).toHaveBeenCalledWith({}, 'user1', undefined);
    });

    it('should prevent stale HTTP caches from delaying catalog polling', async () => {
      const mockRes = createMockResponse();

      await controller.findAll('user1', {}, undefined, mockRes);

      expect(mockRes.setHeader).toHaveBeenCalledWith(
        CACHE_CONTROL_HEADER,
        PRIVATE_CACHE_CONTROL,
      );
    });

    it('should prevent stale HTTP caches for an explicitly published catalog', async () => {
      const mockRes = createMockResponse();

      await controller.findAll(
        'user1',
        { status: OpportunityStatus.PUBLISHED },
        undefined,
        mockRes,
      );

      expect(mockRes.setHeader).toHaveBeenCalledWith(
        CACHE_CONTROL_HEADER,
        PRIVATE_CACHE_CONTROL,
      );
    });

    it('sets private Cache-Control header when query status is non-published', async () => {
      const mockRes = createMockResponse();

      await controller.findAll(
        'moderator1',
        { status: OpportunityStatus.READY_FOR_REVIEW },
        ['OPPORTUNITIES_MODERATOR'],
        mockRes,
      );

      expect(mockRes.setHeader).toHaveBeenCalledWith(
        CACHE_CONTROL_HEADER,
        PRIVATE_CACHE_CONTROL,
      );
    });

    it('does not set Cache-Control header when service.findAll throws', async () => {
      const mockRes = createMockResponse();

      (service.findAll as jest.Mock).mockRejectedValueOnce(
        new ForbiddenException('Forbidden'),
      );

      await expect(
        controller.findAll(
          'user1',
          { status: OpportunityStatus.DRAFT },
          ['MOODLE_STUDENT'],
          mockRes,
        ),
      ).rejects.toThrow(ForbiddenException);

      expect(mockRes.setHeader).not.toHaveBeenCalled();
    });
  });

  describe('getMyOpportunities', () => {
    it('throws ForbiddenException when userId is empty', () => {
      expect(() => controller.getMyOpportunities('')).toThrow(
        ForbiddenException,
      );
    });

    it('delegates to service.getMyOpportunities', async () => {
      await controller.getMyOpportunities('user1');
      expect(service.getMyOpportunities).toHaveBeenCalledWith('user1');
    });
  });

  describe('withdrawApplication', () => {
    it('throws ForbiddenException when userId is empty', () => {
      expect(() => controller.withdrawApplication('', 'app1')).toThrow(
        ForbiddenException,
      );
    });

    it('delegates to service.withdrawApplication', async () => {
      await controller.withdrawApplication('user1', 'app1');
      expect(service.withdrawApplication).toHaveBeenCalledWith('user1', 'app1');
    });
  });

  describe('getMyApplications', () => {
    it('forwards caller roles for current permission verification', async () => {
      await controller.getMyApplications('user1', ['OPPORTUNITIES_MODERATOR']);
      expect(service.getMyApplications).toHaveBeenCalledWith('user1', [
        'OPPORTUNITIES_MODERATOR',
      ]);
    });

    it('throws ForbiddenException when userId is empty', () => {
      expect(() => controller.getMyApplications('')).toThrow(
        ForbiddenException,
      );
    });

    it('delegates to service.getMyApplications with default empty roles', async () => {
      await controller.getMyApplications('user1');
      expect(service.getMyApplications).toHaveBeenCalledWith('user1', []);
    });
  });

  describe('findOne', () => {
    it('returns a private unavailable preview', async () => {
      const preview = { id: 'opp1', title: '', availability: 'temporary' };
      const response = createMockResponse();

      (service.getDetails as jest.Mock).mockResolvedValue(preview);
      await expect(
        controller.findOne('opp1', 'user1', undefined, response),
      ).resolves.toEqual(preview);
      expect(response.setHeader).toHaveBeenCalledWith(
        CACHE_CONTROL_HEADER,
        PRIVATE_CACHE_CONTROL,
      );
    });

    it('preserves NotFoundException for a missing opportunity', async () => {
      const response = createMockResponse();

      (service.getDetails as jest.Mock).mockRejectedValue(
        new NotFoundException(),
      );
      await expect(
        controller.findOne('missing', 'user1', undefined, response),
      ).rejects.toThrow(NotFoundException);
      expect(response.setHeader).not.toHaveBeenCalled();
    });

    it('propagates unexpected service errors', async () => {
      const error = new Error('Database unavailable');

      (service.getDetails as jest.Mock).mockRejectedValue(error);
      await expect(controller.findOne('opp1', 'user1')).rejects.toBe(error);
    });

    it('delegates to service.getDetails', async () => {
      (service.getDetails as jest.Mock).mockResolvedValue({
        id: 'opp1',
        status: OpportunityStatus.PUBLISHED,
      });

      await controller.findOne('opp1', 'user1', ['MOODLE_STUDENT']);
      expect(service.getDetails).toHaveBeenCalledWith('opp1', 'user1', [
        'MOODLE_STUDENT',
      ]);
    });

    it.each([OpportunityStatus.PUBLISHED, OpportunityStatus.DRAFT])(
      'sets private Cache-Control header for a %s opportunity',
      async (status) => {
        (service.getDetails as jest.Mock).mockResolvedValue({
          id: 'opp1',
          status,
        });

        const mockRes = createMockResponse();

        await controller.findOne('opp1', 'user1', ['MOODLE_STUDENT'], mockRes);

        expect(mockRes.setHeader).toHaveBeenCalledWith(
          CACHE_CONTROL_HEADER,
          PRIVATE_CACHE_CONTROL,
        );
      },
    );
  });

  describe('update', () => {
    it('throws ForbiddenException when userId is empty', () => {
      expect(() => controller.update('', 'opp1', {} as any)).toThrow(
        ForbiddenException,
      );
    });

    it('delegates to service.update', async () => {
      await controller.update('user1', 'opp1', {} as any);
      expect(service.update).toHaveBeenCalledWith('user1', 'opp1', {});
    });
  });

  describe('delete', () => {
    it('throws ForbiddenException when userId is empty', () => {
      expect(() => controller.delete('', 'opp1')).toThrow(ForbiddenException);
    });

    it('delegates to service.delete', async () => {
      await controller.delete('user1', 'opp1');
      expect(service.delete).toHaveBeenCalledWith('user1', 'opp1');
    });
  });

  describe('changeStatus', () => {
    it('throws ForbiddenException when userId is empty', () => {
      expect(() =>
        controller.changeStatus('', 'opp1', {
          status: OpportunityStatus.READY_FOR_REVIEW,
        }),
      ).toThrow(ForbiddenException);
    });

    it('delegates to service.changeStatus', async () => {
      await controller.changeStatus('user1', 'opp1', {
        status: OpportunityStatus.READY_FOR_REVIEW,
      });
      expect(service.changeStatus).toHaveBeenCalledWith(
        'user1',
        'opp1',
        OpportunityStatus.READY_FOR_REVIEW,
      );
    });
  });

  describe('changeLifecycleState', () => {
    it('throws ForbiddenException when userId is empty', () => {
      expect(() =>
        controller.changeLifecycleState('', 'opp1', {
          lifecycleState: 'CLOSED',
        } as any),
      ).toThrow(ForbiddenException);
    });

    it('delegates to service.changeLifecycleState', async () => {
      await controller.changeLifecycleState('user1', 'opp1', {
        lifecycleState: 'CLOSED',
      } as any);
      expect(service.changeLifecycleState).toHaveBeenCalledWith(
        'user1',
        'opp1',
        'CLOSED',
      );
    });
  });

  describe('getOpportunityApplications', () => {
    it('throws ForbiddenException when userId is empty', () => {
      expect(() => controller.getOpportunityApplications('', 'opp1')).toThrow(
        ForbiddenException,
      );
    });

    it('delegates to service.getOpportunityApplications', async () => {
      await controller.getOpportunityApplications('user1', 'opp1');
      expect(service.getOpportunityApplications).toHaveBeenCalledWith(
        'user1',
        'opp1',
      );
    });
  });

  describe('updateApplicationStatus', () => {
    it('throws ForbiddenException when userId is empty', () => {
      expect(() =>
        controller.updateApplicationStatus('', 'app1', {
          status: 'ACCEPTED',
        } as any),
      ).toThrow(ForbiddenException);
    });

    it('delegates to service.updateApplicationStatus', async () => {
      await controller.updateApplicationStatus('user1', 'app1', {
        status: 'ACCEPTED',
        reapplyCount: 2,
        comment: 'Welcome',
      } as any);
      expect(service.updateApplicationStatus).toHaveBeenCalledWith({
        userId: 'user1',
        applicationId: 'app1',
        status: 'ACCEPTED',
        reapplyCount: 2,
        ownerComment: 'Welcome',
      });
    });
  });

  describe('apply', () => {
    it('throws ForbiddenException when userId is empty', () => {
      expect(() => controller.apply('', 'opp1', {} as any)).toThrow(
        ForbiddenException,
      );
    });

    it('delegates to service.apply', async () => {
      await controller.apply('user1', 'opp1', {} as any);
      expect(service.apply).toHaveBeenCalledWith('user1', 'opp1', {});
    });
  });

  describe('moderate', () => {
    it('throws ForbiddenException when userId is empty', () => {
      expect(() => controller.moderate('', 'opp1', {} as any)).toThrow(
        ForbiddenException,
      );
    });

    it('delegates to service.moderate', async () => {
      await controller.moderate('user1', 'opp1', {} as any);
      expect(service.moderate).toHaveBeenCalledWith('user1', 'opp1', {});
    });
  });
});

describe('OpportunitiesController HTTP authentication', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;
  let configService: ConfigService;

  const originalEnv: Record<string, string | undefined> = {};
  const mockOpportunitiesService = {
    findAll: jest.fn(),
    getDetails: jest.fn(),
  };
  const mockPrismaService = {
    $connect: jest.fn().mockResolvedValue(undefined),
    $disconnect: jest.fn().mockResolvedValue(undefined),
    user: {
      findUnique: jest.fn(async ({ where }: { where: { id?: string } }) =>
        where.id === 'student-1'
          ? {
              id: 'student-1',
              email: 'student@karazin.ua',
              roles: ['MOODLE_STUDENT'],
            }
          : null,
      ),
    },
  };

  beforeAll(async () => {
    for (const key of [
      'AT_SECRET',
      'RT_SECRET',
      'MOODLE_BASEURL',
      'FEATURE_OPPORTUNITIES',
    ]) {
      originalEnv[key] = process.env[key];
    }

    process.env.AT_SECRET = 'opportunities-auth-test-at-secret-1234567890';
    process.env.RT_SECRET = 'opportunities-auth-test-rt-secret-1234567890';
    process.env.MOODLE_BASEURL = 'https://moodle.karazin.ua';
    process.env.FEATURE_OPPORTUNITIES = 'true';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(mockPrismaService)
      .overrideProvider(OpportunitiesService)
      .useValue(mockOpportunitiesService)
      .compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());

    await app.init();

    jwtService = moduleFixture.get(JwtService);
    configService = moduleFixture.get(ConfigService);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }

    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockOpportunitiesService.findAll.mockResolvedValue([]);
    mockOpportunitiesService.getDetails.mockResolvedValue({
      id: 'opp1',
      status: OpportunityStatus.PUBLISHED,
    });
  });

  it.each([
    { path: '/opportunities', method: 'findAll' as const },
    { path: '/opportunities/opp1', method: 'getDetails' as const },
  ])('rejects unauthenticated GET $path with 401', async ({ path, method }) => {
    await request(app.getHttpServer()).get(path).expect(401);

    expect(mockOpportunitiesService[method]).not.toHaveBeenCalled();
  });

  it.each([
    { path: '/opportunities', method: 'findAll' as const },
    { path: '/opportunities/opp1', method: 'getDetails' as const },
  ])(
    'allows authenticated GET $path with a signed token and sends private Cache-Control',
    async ({ path, method }) => {
      const token = await jwtService.signAsync(
        {
          sub: 'student-1',
          email: 'student@karazin.ua',
          roles: ['MOODLE_STUDENT'],
        },
        { secret: process.env.AT_SECRET },
      );

      await request(app.getHttpServer())
        .get(path)
        .set('Authorization', `Bearer ${token}`)
        .expect(200)
        .expect(CACHE_CONTROL_HEADER, PRIVATE_CACHE_CONTROL);

      expect(mockOpportunitiesService[method]).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    { path: '/opportunities', method: 'findAll' as const },
    { path: '/opportunities/opp1', method: 'getDetails' as const },
  ])(
    'returns 404 for authenticated GET $path when FEATURE_OPPORTUNITIES is disabled',
    async ({ path, method }) => {
      const token = await jwtService.signAsync(
        {
          sub: 'student-1',
          email: 'student@karazin.ua',
          roles: ['MOODLE_STUDENT'],
        },
        { secret: process.env.AT_SECRET },
      );
      const getSpy = jest
        .spyOn(configService, 'get')
        .mockImplementation((key: string) =>
          key === 'FEATURE_OPPORTUNITIES' ? 'false' : process.env[key],
        );

      try {
        await request(app.getHttpServer())
          .get(path)
          .set('Authorization', `Bearer ${token}`)
          .expect(404);

        expect(mockOpportunitiesService[method]).not.toHaveBeenCalled();
      } finally {
        getSpy.mockRestore();
      }
    },
  );
});
