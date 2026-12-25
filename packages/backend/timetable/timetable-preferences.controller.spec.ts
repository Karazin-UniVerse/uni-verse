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
import { TimetablePreferencesController } from './timetable-preferences.controller';
import { TimetablePreferencesService } from './timetable-preferences.service';

describe('TimetablePreferencesController', () => {
  let app: INestApplication;
  let activeRoles: Role[] = [Role.INSTRUCTOR];

  const mockPreferencesService = {
    listPreferenceSemesters: jest.fn(),
    getMySlotPreferences: jest.fn(),
    saveMySlotPreferences: jest.fn(),
    listSemesterSlotPreferences: jest.fn(),
    requestTeacherUnavailability: jest.fn(),
    confirmTeacherUnavailability: jest.fn(),
  };

  const calendarId = '11111111-1111-4111-8111-111111111111';
  const teacherId = '22222222-2222-4222-8222-222222222222';
  const unavailabilityId = '33333333-3333-4333-8333-333333333333';

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [TimetablePreferencesController],
      providers: [
        RolesGuard,
        {
          provide: TimetablePreferencesService,
          useValue: mockPreferencesService,
        },
      ],
    }).compile();

    app = module.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      Object.assign(req, { user: { sub: teacherId, roles: activeRoles } });
      next();
    });
    app.useGlobalPipes(new ValidationPipe(VALIDATION_PIPE_OPTIONS));
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    activeRoles = [Role.INSTRUCTOR];
  });

  afterAll(async () => {
    await app.close();
  });

  it('blocks MOODLE_STUDENT from preferences and unavailability endpoints', async () => {
    activeRoles = [Role.MOODLE_STUDENT];

    await request(app.getHttpServer())
      .get('/timetable/my/slot-preferences/semesters')
      .expect(403);
    await request(app.getHttpServer())
      .get(`/timetable/my/slot-preferences/${calendarId}`)
      .expect(403);
    await request(app.getHttpServer())
      .put(`/timetable/my/slot-preferences/${calendarId}`)
      .send({ slots: [] })
      .expect(403);
    await request(app.getHttpServer())
      .post(`/timetable/teachers/${teacherId}/unavailability`)
      .send({ date: '2026-09-10', pair: 2 })
      .expect(403);
  });

  it('delegates instructor preferences and unavailability and admin confirmation', async () => {
    mockPreferencesService.listPreferenceSemesters.mockResolvedValue([]);
    mockPreferencesService.getMySlotPreferences.mockResolvedValue([]);
    mockPreferencesService.saveMySlotPreferences.mockResolvedValue([]);
    mockPreferencesService.listSemesterSlotPreferences.mockResolvedValue([]);
    mockPreferencesService.requestTeacherUnavailability.mockResolvedValue({
      id: unavailabilityId,
    });
    mockPreferencesService.confirmTeacherUnavailability.mockResolvedValue({
      id: unavailabilityId,
    });

    await request(app.getHttpServer())
      .get('/timetable/my/slot-preferences/semesters')
      .expect(200);
    await request(app.getHttpServer())
      .get(`/timetable/my/slot-preferences/${calendarId}`)
      .expect(200);
    await request(app.getHttpServer())
      .put(`/timetable/my/slot-preferences/${calendarId}`)
      .send({ slots: [] })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/timetable/teachers/${teacherId}/unavailability`)
      .send({ date: '2026-09-10', pair: 2, reason: 'Conference' })
      .expect(201);

    await request(app.getHttpServer())
      .get(`/timetable/semester-calendar/${calendarId}/slot-preferences`)
      .expect(403);
    await request(app.getHttpServer())
      .put(`/timetable/unavailability/${unavailabilityId}/confirm`)
      .send({ isConfirmed: true })
      .expect(403);

    activeRoles = [Role.ADMIN];
    await request(app.getHttpServer())
      .get(`/timetable/semester-calendar/${calendarId}/slot-preferences`)
      .expect(200);
    await request(app.getHttpServer())
      .put(`/timetable/unavailability/${unavailabilityId}/confirm`)
      .send({ isConfirmed: true, reason: 'Approved' })
      .expect(200);

    expect(
      mockPreferencesService.listPreferenceSemesters,
    ).toHaveBeenCalledWith();
    expect(mockPreferencesService.getMySlotPreferences).toHaveBeenCalledWith(
      teacherId,
      calendarId,
    );
    expect(mockPreferencesService.saveMySlotPreferences).toHaveBeenCalledWith(
      teacherId,
      calendarId,
      { slots: [] },
    );
    expect(
      mockPreferencesService.requestTeacherUnavailability,
    ).toHaveBeenCalledWith({
      teacherId,
      dto: { date: '2026-09-10', pair: 2, reason: 'Conference' },
      actorId: teacherId,
      roles: [Role.INSTRUCTOR],
    });
    expect(
      mockPreferencesService.listSemesterSlotPreferences,
    ).toHaveBeenCalledWith(calendarId);
    expect(
      mockPreferencesService.confirmTeacherUnavailability,
    ).toHaveBeenCalledWith(unavailabilityId, {
      isConfirmed: true,
      reason: 'Approved',
    });
  });

  it('applies ParseUUIDPipe on UUID params', () => {
    for (const [method, index] of [
      ['getMySlotPreferences', 1],
      ['saveMySlotPreferences', 1],
      ['listSemesterSlotPreferences', 0],
      ['requestTeacherUnavailability', 0],
      ['confirmTeacherUnavailability', 0],
    ] as const) {
      const metadata = Reflect.getMetadata(
        ROUTE_ARGS_METADATA,
        TimetablePreferencesController,
        method,
      ) as Record<string, { index: number; pipes?: unknown[] }>;
      const param = Object.values(metadata).find(
        (entry) => entry.index === index,
      );

      expect(param?.pipes).toContain(ParseUUIDPipe);
    }
  });
});
