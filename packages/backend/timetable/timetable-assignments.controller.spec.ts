import {
  ParseUUIDPipe,
  ValidationPipe,
  type INestApplication,
} from '@nestjs/common';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import { Role } from '@universe/database';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { RolesGuard } from '../auth/guards/roles.guard';
import { VALIDATION_PIPE_OPTIONS } from '../constants/validation';
import { TimetableAssignmentsController } from './timetable-assignments.controller';
import { TimetableAssignmentsService } from './timetable-assignments.service';

describe('TimetableAssignmentsController', () => {
  let app: INestApplication;
  let activeRoles: Role[] = [Role.ADMIN];

  const mockAssignmentsService = {
    createTeachingAssignment: jest.fn(),
    updateTeachingAssignment: jest.fn(),
    deleteTeachingAssignment: jest.fn(),
    listTeachingAssignments: jest.fn(),
    listTeacherAssignments: jest.fn(),
    updateMeetingUrl: jest.fn(),
  };

  const assignmentId = '11111111-1111-4111-8111-111111111111';
  const planId = '22222222-2222-4222-8222-222222222222';
  const groupId = '33333333-3333-4333-8333-333333333333';

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [TimetableAssignmentsController],
      providers: [
        RolesGuard,
        {
          provide: TimetableAssignmentsService,
          useValue: mockAssignmentsService,
        },
      ],
    }).compile();

    app = module.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      Object.assign(req, { user: { sub: 'user-1', roles: activeRoles } });
      next();
    });
    app.useGlobalPipes(new ValidationPipe(VALIDATION_PIPE_OPTIONS));
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    activeRoles = [Role.ADMIN];
  });

  afterAll(async () => {
    await app.close();
  });

  it('blocks MOODLE_STUDENT from my/assignments and revoked instructors from updateMeetingUrl', async () => {
    activeRoles = [Role.MOODLE_STUDENT];
    await request(app.getHttpServer())
      .get('/timetable/my/assignments')
      .expect(403);

    activeRoles = [Role.OPPORTUNITIES_USER];
    await request(app.getHttpServer())
      .put(`/timetable/assignments/${assignmentId}/meeting-url`)
      .send({ meetingUrl: 'https://meet.google.com/abc' })
      .expect(403);
  });

  it('allows INSTRUCTOR on my/assignments and updateMeetingUrl', async () => {
    mockAssignmentsService.listTeacherAssignments.mockResolvedValue([]);
    mockAssignmentsService.updateMeetingUrl.mockResolvedValue({
      id: assignmentId,
    });
    activeRoles = [Role.INSTRUCTOR];

    await request(app.getHttpServer())
      .get('/timetable/my/assignments')
      .expect(200);
    await request(app.getHttpServer())
      .put(`/timetable/assignments/${assignmentId}/meeting-url`)
      .send({ meetingUrl: 'https://meet.google.com/abc' })
      .expect(200);

    expect(mockAssignmentsService.updateMeetingUrl).toHaveBeenCalledWith({
      assignmentId,
      meetingUrl: 'https://meet.google.com/abc',
      userId: 'user-1',
      roles: [Role.INSTRUCTOR],
    });
  });

  it('restricts assignment CRUD to ADMIN and delegates properly', async () => {
    mockAssignmentsService.createTeachingAssignment.mockResolvedValue({
      id: assignmentId,
    });
    mockAssignmentsService.updateTeachingAssignment.mockResolvedValue({
      id: assignmentId,
    });
    mockAssignmentsService.deleteTeachingAssignment.mockResolvedValue({
      count: 1,
    });
    mockAssignmentsService.listTeachingAssignments.mockResolvedValue([]);

    activeRoles = [Role.INSTRUCTOR];
    await request(app.getHttpServer())
      .delete(`/timetable/assignments/${assignmentId}`)
      .expect(403);
    await request(app.getHttpServer())
      .get(`/timetable/assignments?curriculumPlanId=${planId}`)
      .expect(403);

    activeRoles = [Role.ADMIN];
    await request(app.getHttpServer())
      .post('/timetable/assignments')
      .send({
        curriculumPlanId: planId,
        disciplineTitle: 'Math',
        teachingType: 'LECTURE',
        academicHours: 32,
        groupId,
      })
      .expect(201);
    await request(app.getHttpServer())
      .put(`/timetable/assignments/${assignmentId}`)
      .send({ disciplineTitle: 'Algebra' })
      .expect(200);
    await request(app.getHttpServer())
      .delete(`/timetable/assignments/${assignmentId}`)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/timetable/assignments?curriculumPlanId=${planId}`)
      .expect(200);
  });

  it('applies ParseUUIDPipe on id params', () => {
    for (const method of [
      'updateTeachingAssignment',
      'deleteTeachingAssignment',
      'updateMeetingUrl',
    ] as const) {
      const metadata = Reflect.getMetadata(
        ROUTE_ARGS_METADATA,
        TimetableAssignmentsController,
        method,
      ) as Record<string, { index: number; pipes?: unknown[] }>;
      const paramZero = Object.values(metadata).find(
        (entry) => entry.index === 0,
      );

      expect(paramZero?.pipes).toContain(ParseUUIDPipe);
    }
  });
});
