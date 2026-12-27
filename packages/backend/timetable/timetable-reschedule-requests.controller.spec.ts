import {
  HttpStatus,
  ParseUUIDPipe,
  ValidationPipe,
  type INestApplication,
} from '@nestjs/common';
import {
  HTTP_CODE_METADATA,
  ROUTE_ARGS_METADATA,
} from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import { Role } from '@universe/database';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { RolesGuard } from '../auth/guards/roles.guard';
import { VALIDATION_PIPE_OPTIONS } from '../constants/validation';
import { TimetableRescheduleRequestsController } from './timetable-reschedule-requests.controller';
import { TimetableRescheduleRequestsService } from './timetable-reschedule-requests.service';
import { TimetableReschedulingService } from './timetable-rescheduling.service';

describe('TimetableRescheduleRequestsController', () => {
  let app: INestApplication;
  let controller: TimetableRescheduleRequestsController;
  let activeRoles: Role[] = [Role.ADMIN];
  let activeUserId = 'user-1';

  const mockRequestsService = {
    create: jest.fn(),
    listMine: jest.fn(),
    listForReview: jest.fn(),
    approve: jest.fn(),
    reject: jest.fn(),
  };

  const mockReschedulingService = {
    preview: jest.fn(),
    reschedule: jest.fn(),
  };

  const eventId = '8ec5db6a-98ae-4f88-a7d8-bd645e53404d';
  const requestId = '11111111-1111-4111-8111-111111111111';
  const proposal = {
    eventId,
    newDate: '2027-10-05',
    newPair: 2,
    scope: 'ONCE' as const,
    reason: 'Conference',
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [TimetableRescheduleRequestsController],
      providers: [
        RolesGuard,
        {
          provide: TimetableRescheduleRequestsService,
          useValue: mockRequestsService,
        },
        {
          provide: TimetableReschedulingService,
          useValue: mockReschedulingService,
        },
      ],
    }).compile();

    controller = module.get(TimetableRescheduleRequestsController);
    app = module.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      Object.assign(req, {
        user: { sub: activeUserId, roles: activeRoles },
      });
      next();
    });
    app.useGlobalPipes(new ValidationPipe(VALIDATION_PIPE_OPTIONS));
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    activeRoles = [Role.ADMIN];
    activeUserId = 'user-1';
  });

  afterAll(async () => {
    await app.close();
  });

  it('routes preview with ADMIN or INSTRUCTOR mode based on session roles', async () => {
    mockReschedulingService.preview.mockResolvedValue({ changes: [] });

    activeRoles = [Role.INSTRUCTOR];
    activeUserId = 'teacher-1';
    await request(app.getHttpServer())
      .post('/timetable/reschedule-preview')
      .send(proposal)
      .expect(200);
    expect(mockReschedulingService.preview).toHaveBeenCalledWith(
      proposal,
      'teacher-1',
      Role.INSTRUCTOR,
    );

    activeRoles = [Role.ADMIN];
    activeUserId = 'admin-1';
    await request(app.getHttpServer())
      .post('/timetable/reschedule-preview')
      .send(proposal)
      .expect(200);
    expect(mockReschedulingService.preview).toHaveBeenCalledWith(
      proposal,
      'admin-1',
      Role.ADMIN,
    );
  });

  it('delegates create and listMine for INSTRUCTOR and blocks non-instructors', async () => {
    mockRequestsService.create.mockResolvedValue({ id: requestId });
    mockRequestsService.listMine.mockResolvedValue({ items: [] });

    activeRoles = [Role.MOODLE_STUDENT];
    await request(app.getHttpServer())
      .post('/timetable/my/reschedule-requests')
      .send(proposal)
      .expect(403);
    await request(app.getHttpServer())
      .get('/timetable/my/reschedule-requests')
      .expect(403);

    activeRoles = [Role.INSTRUCTOR];
    activeUserId = 'teacher-1';
    await request(app.getHttpServer())
      .post('/timetable/my/reschedule-requests')
      .send(proposal)
      .expect(201);
    await request(app.getHttpServer())
      .get('/timetable/my/reschedule-requests?page=1&pageSize=20')
      .expect(200);

    expect(mockRequestsService.create).toHaveBeenCalledWith(
      'teacher-1',
      proposal,
    );
    expect(mockRequestsService.listMine).toHaveBeenCalledWith('teacher-1', {
      page: 1,
      pageSize: 20,
    });
  });

  it.each([Role.INSTRUCTOR, Role.MOODLE_STUDENT, Role.OPPORTUNITIES_USER])(
    'rejects non-admin role %s via RolesGuard on review and direct rescheduling routes',
    async (role) => {
      activeRoles = [role];

      await request(app.getHttpServer())
        .get('/timetable/reschedule-requests')
        .expect(403);
      await request(app.getHttpServer())
        .post(`/timetable/reschedule-requests/${requestId}/approve`)
        .expect(403);
      await request(app.getHttpServer())
        .post(`/timetable/reschedule-requests/${requestId}/reject`)
        .send({ explanation: 'No' })
        .expect(403);
      await request(app.getHttpServer())
        .patch(`/timetable/events/${eventId}/reschedule`)
        .send({
          newDate: '2027-10-05',
          newPair: 2,
          scope: 'ONCE',
          reason: 'Move',
        })
        .expect(403);
    },
  );

  it('delegates admin review and direct rescheduling routes with 200 OK', async () => {
    mockRequestsService.listForReview.mockResolvedValue({ items: [] });
    mockRequestsService.approve.mockResolvedValue({ id: requestId });
    mockRequestsService.reject.mockResolvedValue({ id: requestId });
    mockReschedulingService.reschedule.mockResolvedValue({ changes: [] });

    await request(app.getHttpServer())
      .get('/timetable/reschedule-requests?status=PENDING')
      .expect(200);
    await request(app.getHttpServer())
      .post(`/timetable/reschedule-requests/${requestId}/approve`)
      .expect(200);
    await request(app.getHttpServer())
      .post(`/timetable/reschedule-requests/${requestId}/reject`)
      .send({ explanation: 'Room conflict' })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/timetable/events/${eventId}/reschedule`)
      .send({
        newDate: '2027-10-05',
        newPair: 2,
        scope: 'SERIES',
        reason: 'Schedule sync',
      })
      .expect(200);

    expect(mockRequestsService.listForReview).toHaveBeenCalledWith({
      status: 'PENDING',
    });
    expect(mockRequestsService.approve).toHaveBeenCalledWith(
      requestId,
      'user-1',
    );
    expect(mockRequestsService.reject).toHaveBeenCalledWith(
      requestId,
      'user-1',
      'Room conflict',
    );
    expect(mockReschedulingService.reschedule).toHaveBeenCalledWith(
      {
        eventId,
        newDate: '2027-10-05',
        newPair: 2,
        scope: 'SERIES',
        reason: 'Schedule sync',
      },
      'user-1',
    );
  });

  it('configures ParseUUIDPipe and @HttpCode(HttpStatus.OK) metadata', () => {
    for (const method of ['approve', 'reject', 'reschedule'] as const) {
      const metadata = Reflect.getMetadata(
        ROUTE_ARGS_METADATA,
        TimetableRescheduleRequestsController,
        method,
      ) as Record<string, { index: number; pipes?: unknown[] }>;
      const paramZero = Object.values(metadata).find(
        (entry) => entry.index === 0,
      );

      expect(paramZero?.pipes).toContain(ParseUUIDPipe);
    }

    for (const method of ['preview', 'approve', 'reject'] as const) {
      expect(Reflect.getMetadata(HTTP_CODE_METADATA, controller[method])).toBe(
        HttpStatus.OK,
      );
    }
  });
});
