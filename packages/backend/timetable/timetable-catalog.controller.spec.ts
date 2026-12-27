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
import { TimetableCatalogController } from './timetable-catalog.controller';
import { TimetableCatalogService } from './timetable-catalog.service';

describe('TimetableCatalogController', () => {
  let app: INestApplication;
  let activeRoles: Role[] = [Role.ADMIN];

  const mockCatalogService = {
    createAcademicGroup: jest.fn(),
    listAcademicGroups: jest.fn(),
    listAcademicStreams: jest.fn(),
    listTeachers: jest.fn(),
    createCurriculumPlan: jest.fn(),
    listCurriculumPlans: jest.fn(),
    getCurriculumPlan: jest.fn(),
    configureSemesterCalendar: jest.fn(),
    getSemesterCalendar: jest.fn(),
  };

  const planId = '11111111-1111-4111-8111-111111111111';

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [TimetableCatalogController],
      providers: [
        RolesGuard,
        { provide: TimetableCatalogService, useValue: mockCatalogService },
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

  it('restricts /groups and /streams to ADMIN only', async () => {
    mockCatalogService.listAcademicGroups.mockResolvedValue([]);
    mockCatalogService.listAcademicStreams.mockResolvedValue([]);

    activeRoles = [Role.OPPORTUNITIES_USER];
    await request(app.getHttpServer()).get('/timetable/groups').expect(403);
    await request(app.getHttpServer()).get('/timetable/streams').expect(403);

    activeRoles = [Role.MOODLE_STUDENT];
    await request(app.getHttpServer()).get('/timetable/groups').expect(403);
    await request(app.getHttpServer()).get('/timetable/streams').expect(403);

    activeRoles = [Role.INSTRUCTOR];
    await request(app.getHttpServer()).get('/timetable/groups').expect(403);
    await request(app.getHttpServer()).get('/timetable/streams').expect(403);

    activeRoles = [Role.ADMIN];
    await request(app.getHttpServer()).get('/timetable/groups').expect(200);
    await request(app.getHttpServer()).get('/timetable/streams').expect(200);
  });

  it('restricts write and admin catalog routes to ADMIN', async () => {
    activeRoles = [Role.INSTRUCTOR];

    await request(app.getHttpServer()).get('/timetable/teachers').expect(403);
    await request(app.getHttpServer())
      .get('/timetable/curriculum-plans')
      .expect(403);
    await request(app.getHttpServer())
      .get(`/timetable/curriculum-plans/${planId}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/timetable/calendar?academicYear=2026/2027&semester=1')
      .expect(403);
    await request(app.getHttpServer())
      .post('/timetable/groups')
      .send({
        code: 'CS-101',
        degreeLevel: 'BACHELOR',
        studyForm: 'FULL_TIME',
        entryYear: 2026,
        academicYear: '2026/2027',
      })
      .expect(403);
    await request(app.getHttpServer())
      .post('/timetable/curriculum-plans')
      .send({
        faculty: 'CS',
        title: 'Plan 1',
        academicYear: '2026/2027',
        semester: 1,
      })
      .expect(403);
    await request(app.getHttpServer())
      .post('/timetable/calendar')
      .send({
        academicYear: '2026/2027',
        semester: 1,
        startDate: '2026-09-07',
        teachingWeeks: 16,
      })
      .expect(403);
  });

  it('delegates admin catalog endpoints and drops legacy semester-calendar route alias', async () => {
    mockCatalogService.createAcademicGroup.mockResolvedValue({ id: 'g-1' });
    mockCatalogService.listTeachers.mockResolvedValue([]);
    mockCatalogService.createCurriculumPlan.mockResolvedValue({ id: planId });
    mockCatalogService.listCurriculumPlans.mockResolvedValue([]);
    mockCatalogService.getCurriculumPlan.mockResolvedValue({ id: planId });
    mockCatalogService.configureSemesterCalendar.mockResolvedValue({
      id: 'cal-1',
    });
    mockCatalogService.getSemesterCalendar.mockResolvedValue({ id: 'cal-1' });

    await request(app.getHttpServer())
      .post('/timetable/groups')
      .send({
        code: 'CS-101',
        degreeLevel: 'BACHELOR',
        studyForm: 'FULL_TIME',
        entryYear: 2026,
        academicYear: '2026/2027',
      })
      .expect(201);
    await request(app.getHttpServer()).get('/timetable/teachers').expect(200);
    await request(app.getHttpServer())
      .post('/timetable/curriculum-plans')
      .send({
        faculty: 'CS',
        title: 'Plan 1',
        academicYear: '2026/2027',
        semester: 1,
      })
      .expect(201);
    await request(app.getHttpServer())
      .get('/timetable/curriculum-plans')
      .expect(200);
    await request(app.getHttpServer())
      .get(`/timetable/curriculum-plans/${planId}`)
      .expect(200);
    await request(app.getHttpServer())
      .post('/timetable/calendar')
      .send({
        academicYear: '2026/2027',
        semester: 1,
        startDate: '2026-09-07',
        teachingWeeks: 16,
      })
      .expect(201);
    await request(app.getHttpServer())
      .get('/timetable/calendar?academicYear=2026/2027&semester=1')
      .expect(200);
    await request(app.getHttpServer())
      .get('/timetable/semester-calendar?academicYear=2026/2027&semester=1')
      .expect(404);
  });

  it('applies ParseUUIDPipe on curriculum-plans/:id', () => {
    const metadata = Reflect.getMetadata(
      ROUTE_ARGS_METADATA,
      TimetableCatalogController,
      'getCurriculumPlan',
    ) as Record<string, { index: number; pipes?: unknown[] }>;
    const paramZero = Object.values(metadata).find(
      (entry) => entry.index === 0,
    );

    expect(paramZero?.pipes).toContain(ParseUUIDPipe);
  });
});
