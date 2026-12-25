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
import { TimetableDraftsController } from './timetable-drafts.controller';
import { TimetableGenerationService } from './timetable-generation.service';

describe('TimetableDraftsController', () => {
  let app: INestApplication;
  let controller: TimetableDraftsController;
  let activeRoles: Role[] = [Role.ADMIN];

  const mockGenerationService = {
    generateTimetableDraft: jest.fn(),
    adjustDraftSlot: jest.fn(),
    publishTimetableVersion: jest.fn(),
  };

  const planId = '11111111-1111-4111-8111-111111111111';
  const versionId = '22222222-2222-4222-8222-222222222222';
  const assignmentId = '33333333-3333-4333-8333-333333333333';

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [TimetableDraftsController],
      providers: [
        RolesGuard,
        {
          provide: TimetableGenerationService,
          useValue: mockGenerationService,
        },
      ],
    }).compile();

    controller = module.get(TimetableDraftsController);
    app = module.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      Object.assign(req, { user: { sub: 'admin-1', roles: activeRoles } });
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

  it('restricts draft generation, adjustment, and publication to ADMIN', async () => {
    activeRoles = [Role.INSTRUCTOR];

    await request(app.getHttpServer())
      .post(`/timetable/plans/${planId}/generate`)
      .send({ maxCandidates: 1 })
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/timetable/versions/${versionId}/slots`)
      .send({
        teachingAssignmentId: assignmentId,
        fromWeekday: 1,
        fromPair: 1,
        toWeekday: 2,
        toPair: 2,
      })
      .expect(403);
    await request(app.getHttpServer())
      .post(`/timetable/versions/${versionId}/publish`)
      .expect(403);
  });

  it('delegates draft endpoints and returns 200 OK on publish', async () => {
    mockGenerationService.generateTimetableDraft.mockResolvedValue({
      versionId,
    });
    mockGenerationService.adjustDraftSlot.mockResolvedValue({ id: versionId });
    mockGenerationService.publishTimetableVersion.mockResolvedValue({
      id: versionId,
    });

    await request(app.getHttpServer())
      .post(`/timetable/plans/${planId}/generate`)
      .send({ maxCandidates: 2, compactSaturdays: true })
      .expect(201);
    await request(app.getHttpServer())
      .patch(`/timetable/versions/${versionId}/slots`)
      .send({
        teachingAssignmentId: assignmentId,
        fromWeekday: 1,
        fromPair: 1,
        toWeekday: 2,
        toPair: 2,
      })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/timetable/versions/${versionId}/publish`)
      .expect(200);

    expect(mockGenerationService.generateTimetableDraft).toHaveBeenCalledWith(
      planId,
      { maxCandidates: 2, compactSaturdays: true },
      'admin-1',
    );
    expect(mockGenerationService.publishTimetableVersion).toHaveBeenCalledWith(
      versionId,
    );
  });

  it('sets @HttpCode(HttpStatus.OK) on publish and ParseUUIDPipe on id params', () => {
    expect(
      Reflect.getMetadata(
        HTTP_CODE_METADATA,
        controller.publishTimetableVersion,
      ),
    ).toBe(HttpStatus.OK);

    for (const method of [
      'generateTimetableDraft',
      'adjustDraftSlot',
      'publishTimetableVersion',
    ] as const) {
      const metadata = Reflect.getMetadata(
        ROUTE_ARGS_METADATA,
        TimetableDraftsController,
        method,
      ) as Record<string, { index: number; pipes?: unknown[] }>;
      const paramZero = Object.values(metadata).find(
        (entry) => entry.index === 0,
      );

      expect(paramZero?.pipes).toContain(ParseUUIDPipe);
    }
  });
});
