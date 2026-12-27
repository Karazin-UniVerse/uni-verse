import {
  BadRequestException,
  ConflictException,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Role, TeachingType } from '@universe/database';
import { RESCHEDULE_ERROR } from '@universe/core/constants/timetable';
import { AtGuard } from '../auth/guards/at.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { VALIDATION_PIPE_OPTIONS } from '../constants/validation';
import { PrismaService } from '../prisma/prisma.service';
import { FeedTokenThrottlerGuard } from '../timetable/guards/feed-token-throttler.guard';
import { TimetableCatalogService } from '../timetable/timetable-catalog.service';
import { TimetableFeedController } from '../timetable/timetable-feed.controller';
import { TimetableFeedService } from '../timetable/timetable-feed.service';
import { TimetableGenerationService } from '../timetable/timetable-generation.service';
import { TimetableRescheduleRequestsService } from '../timetable/timetable-reschedule-requests.service';
import { TimetableReschedulingService } from '../timetable/timetable-rescheduling.service';
import { TimetableSolverService } from '../timetable/timetable-solver';
import { toIsoDateString } from '../timetable/timetable.helpers';
import { UserController } from '../user/user.controller';
import { UserService } from '../user/user.service';

describe('Timetable rescheduling concurrency (PostgreSQL integration)', () => {
  const testDbUrl = process.env.TIMETABLE_TEST_DATABASE_URL;
  const dbName = testDbUrl
    ? new URL(testDbUrl).pathname.replace(/^\//, '')
    : '';

  if (!testDbUrl || !dbName.endsWith('_test')) {
    it('requires a dedicated TIMETABLE_TEST_DATABASE_URL whose database name ends with _test', () => {
      expect(testDbUrl).toBeTruthy();
      expect(dbName).toMatch(/_test$/);
    });

    return;
  }

  let client1: PrismaClient;
  let client2: PrismaClient;
  let solver1: TimetableSolverService;
  let rescheduling1: TimetableReschedulingService;
  let rescheduling2: TimetableReschedulingService;
  let requests1: TimetableRescheduleRequestsService;
  let requests2: TimetableRescheduleRequestsService;
  let catalog1: TimetableCatalogService;
  let generation1: TimetableGenerationService;
  let feed1: TimetableFeedService;

  const ids = {
    student: '00000000-0000-4000-8000-000000000071',
    admin: 'pg-test-admin',
    teacher: 'pg-test-teacher',
    group1: '00000000-0000-4000-8000-000000000001',
    group2: '00000000-0000-4000-8000-000000000002',
    plan1: '00000000-0000-4000-8000-000000000011',
    plan2: '00000000-0000-4000-8000-000000000012',
    calendar: '00000000-0000-4000-8000-000000000021',
    assign1: '00000000-0000-4000-8000-000000000031',
    assign2: '00000000-0000-4000-8000-000000000032',
    ver1: '00000000-0000-4000-8000-000000000041',
    ver2: '00000000-0000-4000-8000-000000000042',
    evt1: '00000000-0000-4000-8000-000000000051',
    evt2: '00000000-0000-4000-8000-000000000052',
    evtDraft: '00000000-0000-4000-8000-000000000053',
  };

  async function cleanup(): Promise<void> {
    await client1.timetableRescheduleAudit.deleteMany({
      where: { eventId: { in: [ids.evt1, ids.evt2, ids.evtDraft] } },
    });
    await client1.timetableRescheduleOccurrence.deleteMany({
      where: { eventId: { in: [ids.evt1, ids.evt2, ids.evtDraft] } },
    });
    await client1.timetableRescheduleRequest.deleteMany({
      where: { eventId: { in: [ids.evt1, ids.evt2, ids.evtDraft] } },
    });
    await client1.timetableVersion.deleteMany({
      where: { id: { in: [ids.ver1, ids.ver2] } },
    });
    await client1.teachingAssignment.deleteMany({
      where: { id: { in: [ids.assign1, ids.assign2] } },
    });
    await client1.curriculumPlan.deleteMany({
      where: { id: { in: [ids.plan1, ids.plan2] } },
    });
    await client1.semesterCalendar.deleteMany({
      where: { id: ids.calendar },
    });
    await client1.academicGroup.deleteMany({
      where: { id: { in: [ids.group1, ids.group2] } },
    });
    await client1.user.deleteMany({
      where: { id: { in: [ids.admin, ids.teacher, ids.student] } },
    });
  }

  async function seedBase(): Promise<void> {
    await client1.user.createMany({
      data: [
        {
          id: ids.admin,
          email: 'pg-admin@karazin.ua',
          name: 'Admin',
          password: 'hash',
          roles: [Role.ADMIN],
        },
        {
          id: ids.teacher,
          email: 'pg-teacher@karazin.ua',
          name: 'Teacher',
          password: 'hash',
          roles: [Role.INSTRUCTOR],
        },
      ],
    });
    await client1.academicGroup.createMany({
      data: [
        {
          id: ids.group1,
          code: 'PG-1',
          degreeLevel: 'BACHELOR',
          studyForm: 'FULL_TIME',
          entryYear: 2026,
          academicYear: '2028/2029',
        },
        {
          id: ids.group2,
          code: 'PG-2',
          degreeLevel: 'BACHELOR',
          studyForm: 'FULL_TIME',
          entryYear: 2026,
          academicYear: '2028/2029',
        },
      ],
    });
    await client1.semesterCalendar.create({
      data: {
        id: ids.calendar,
        academicYear: '2028/2029',
        semester: 1,
        startDate: new Date('2028-09-04'),
        teachingWeeks: 16,
        excludedDates: [],
        makeupSaturdays: [],
      },
    });
    await client1.curriculumPlan.createMany({
      data: [
        {
          id: ids.plan1,
          faculty: 'CS',
          title: 'Plan 1',
          academicYear: '2028/2029',
          semester: 1,
        },
        {
          id: ids.plan2,
          faculty: 'CS',
          title: 'Plan 2',
          academicYear: '2028/2029',
          semester: 1,
        },
      ],
    });
    await client1.teachingAssignment.createMany({
      data: [
        {
          id: ids.assign1,
          curriculumPlanId: ids.plan1,
          disciplineTitle: 'Course 1',
          teachingType: TeachingType.LECTURE,
          academicHours: 2,
          teacherId: ids.teacher,
          groupId: ids.group1,
        },
        {
          id: ids.assign2,
          curriculumPlanId: ids.plan2,
          disciplineTitle: 'Course 2',
          teachingType: TeachingType.LECTURE,
          academicHours: 2,
          teacherId: ids.teacher,
          groupId: ids.group2,
        },
      ],
    });
    await client1.timetableVersion.create({
      data: {
        id: ids.ver1,
        semesterCalendarId: ids.calendar,
        status: 'PUBLISHED',
        createdById: ids.admin,
        events: {
          create: [
            {
              id: ids.evt1,
              teachingAssignmentId: ids.assign1,
              teacherIdSnapshot: ids.teacher,
              stableKey: `${ids.assign1}:2028-09-04:1`,
              date: new Date('2028-09-04'),
              pair: 1,
              pairSpan: 1,
            },
            {
              id: ids.evt2,
              teachingAssignmentId: ids.assign2,
              teacherIdSnapshot: ids.teacher,
              stableKey: `${ids.assign2}:2028-09-05:1`,
              date: new Date('2028-09-05'),
              pair: 1,
              pairSpan: 1,
            },
          ],
        },
      },
    });
  }

  beforeAll(async () => {
    client1 = new PrismaClient({
      adapter: new PrismaPg({ connectionString: testDbUrl }),
    });
    client2 = new PrismaClient({
      adapter: new PrismaPg({ connectionString: testDbUrl }),
    });
    await client1.$connect();
    await client2.$connect();
    solver1 = new TimetableSolverService();
    rescheduling1 = new TimetableReschedulingService(
      client1 as unknown as PrismaService,
    );
    rescheduling2 = new TimetableReschedulingService(
      client2 as unknown as PrismaService,
    );
    requests1 = new TimetableRescheduleRequestsService(
      client1 as unknown as PrismaService,
      rescheduling1,
    );
    requests2 = new TimetableRescheduleRequestsService(
      client2 as unknown as PrismaService,
      rescheduling2,
    );
    catalog1 = new TimetableCatalogService(client1 as unknown as PrismaService);
    generation1 = new TimetableGenerationService(
      client1 as unknown as PrismaService,
      solver1,
    );
    feed1 = new TimetableFeedService(client1 as unknown as PrismaService);
  });

  beforeEach(async () => {
    await cleanup();
    await seedBase();
  });

  afterAll(async () => {
    await cleanup();
    await solver1.onModuleDestroy();
    await client1.$disconnect();
    await client2.$disconnect();
  });

  it('serves published group classes to the student after an administrator assigns membership', async () => {
    await client1.user.create({
      data: {
        id: ids.student,
        email: 'pg-student@example.com',
        password: '',
        roles: [Role.MOODLE_STUDENT],
      },
    });
    const subgroup = await client1.academicSubgroup.create({
      data: { academicGroupId: ids.group1, name: 'Lab A' },
    });
    const module = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 60 }])],
      controllers: [UserController, TimetableFeedController],
      providers: [
        UserService,
        RolesGuard,
        FeedTokenThrottlerGuard,
        { provide: PrismaService, useValue: client1 },
        { provide: TimetableFeedService, useValue: feed1 },
      ],
    })
      .overrideGuard(AtGuard)
      .useValue({ canActivate: () => true })
      .compile();
    const app = module.createNestApplication();

    app.use((req: Request, _res: Response, next: NextFunction) => {
      Object.assign(req, {
        user:
          req.method === 'PUT'
            ? { sub: ids.admin, roles: [Role.ADMIN] }
            : { sub: ids.student, roles: [Role.MOODLE_STUDENT] },
      });
      next();
    });
    app.useGlobalPipes(new ValidationPipe(VALIDATION_PIPE_OPTIONS));

    try {
      await app.init();
      const server = request(app.getHttpServer());
      const path = `/user/${ids.student}/academic-membership`;

      await server.get('/timetable/my/events').expect(200, []);
      await server
        .put(path)
        .send({ academicGroupId: ids.group1, academicSubgroupId: subgroup.id })
        .expect(204);
      await server
        .put(path)
        .send({ academicGroupId: ids.group2, academicSubgroupId: subgroup.id })
        .expect(404);
      const schedule = await server.get('/timetable/my/events').expect(200);

      expect(schedule.body).toEqual([
        expect.objectContaining({ id: ids.evt1 }),
      ]);
      await server.put(path).send({ academicGroupId: null }).expect(204);
      await server.get('/timetable/my/events').expect(200, []);
    } finally {
      await app.close();
    }
  });

  it('allows only one of two concurrent moves into the same teacher slot', async () => {
    const outcomes = await Promise.allSettled([
      rescheduling1.reschedule(
        {
          eventId: ids.evt1,
          newDate: '2028-09-06',
          newPair: 2,
          scope: 'ONCE',
          reason: 'Move 1',
        },
        ids.admin,
      ),
      rescheduling2.reschedule(
        {
          eventId: ids.evt2,
          newDate: '2028-09-06',
          newPair: 2,
          scope: 'ONCE',
          reason: 'Move 2',
        },
        ids.admin,
      ),
    ]);

    expect(
      outcomes.filter((outcome) => outcome.status === 'fulfilled'),
    ).toHaveLength(1);
    const rejected = outcomes.filter(
      (outcome) => outcome.status === 'rejected',
    );

    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(
      ConflictException,
    );
    expect(
      await client1.timetableRescheduleAudit.count({
        where: { eventId: { in: [ids.evt1, ids.evt2, ids.evtDraft] } },
      }),
    ).toBe(1);
  });

  it('persists generated short-semester compensation on the draft, not the calendar', async () => {
    await client1.semesterCalendar.update({
      where: { id: ids.calendar },
      data: { teachingWeeks: 14 },
    });
    await client1.teachingAssignment.update({
      where: { id: ids.assign1 },
      data: { academicHours: 32 },
    });
    const generated = await generation1.generateTimetableDraft(
      ids.plan1,
      {
        maxCandidates: 1,
        timeoutMs: 5000,
      },
      ids.admin,
    );
    const versionId = generated.versionIds[0];

    try {
      const version = await client1.timetableVersion.findUniqueOrThrow({
        where: { id: versionId },
        include: { events: true, semesterCalendar: true },
      });

      expect(version.events).toHaveLength(16);
      expect(version.automaticMakeupDates.length).toBeGreaterThan(0);
      expect(version.automaticMakeupDates).toEqual(
        generated.candidates[0].automaticMakeupDates,
      );
      expect(version.automaticMakeupDays).toEqual(
        generated.candidates[0].automaticMakeupDays,
      );
      expect(version.automaticMakeupDays).toHaveLength(2);
      expect(version.semesterCalendar.makeupSaturdays).toEqual([]);
      await generation1.publishTimetableVersion(versionId);

      const makeup = version.events.find((event) =>
        version.automaticMakeupDates.includes(
          event.date.toISOString().slice(0, 10),
        ),
      );

      expect(makeup).toBeDefined();

      if (!makeup) {
        throw new Error('Generated fixture must contain a makeup event');
      }

      await rescheduling2.reschedule(
        {
          eventId: makeup.id,
          newDate: makeup.date.toISOString().slice(0, 10),
          newPair: makeup.pair === 1 ? 2 : 1,
          scope: 'ONCE',
          reason: 'Adjust one published compensation lesson',
        },
        ids.admin,
      );
      const reloaded = await client1.timetableVersion.findUniqueOrThrow({
        where: { id: versionId },
      });

      expect(reloaded.automaticMakeupDays).toEqual(version.automaticMakeupDays);
    } finally {
      await client1.timetableRescheduleAudit.deleteMany({
        where: { event: { timetableVersionId: versionId } },
      });
      await client1.timetableVersion.delete({ where: { id: versionId } });
    }
  });

  it('reloads version-specific Saturday authorization without changing the shared calendar', async () => {
    const saturday = '2028-09-09';

    await client1.timetableVersion.update({
      where: { id: ids.ver1 },
      data: { automaticMakeupDates: [saturday] },
    });
    await rescheduling2.reschedule(
      {
        eventId: ids.evt1,
        newDate: saturday,
        newPair: 2,
        scope: 'ONCE',
        reason: 'Makeup Saturday',
      },
      ids.admin,
    );
    const saved = await client1.timetableEvent.findUniqueOrThrow({
      where: { id: ids.evt1 },
    });
    const calendar = await client1.semesterCalendar.findUniqueOrThrow({
      where: { id: ids.calendar },
    });

    expect(saved.date.toISOString().slice(0, 10)).toBe(saturday);
    expect(calendar.makeupSaturdays).toEqual([]);
    await client1.timetableVersion.update({
      where: { id: ids.ver1 },
      data: { status: 'DRAFT' },
    });
    await generation1.publishTimetableVersion(ids.ver1);

    const published = await client1.timetableVersion.findUniqueOrThrow({
      where: { id: ids.ver1 },
    });

    expect(published.status).toBe('PUBLISHED');
    expect(published.automaticMakeupDates).toEqual([saturday]);
  });

  it('rejects publication when calendar edits invalidate a saved compensation date', async () => {
    await client1.timetableVersion.update({
      where: { id: ids.ver1 },
      data: { status: 'DRAFT', automaticMakeupDates: ['2028-09-09'] },
    });
    await client1.timetableEvent.update({
      where: { id: ids.evt1 },
      data: { date: new Date('2028-09-09') },
    });
    await client1.semesterCalendar.update({
      where: { id: ids.calendar },
      data: { excludedDates: ['2028-09-09'] },
    });

    await expect(generation1.publishTimetableVersion(ids.ver1)).rejects.toThrow(
      ConflictException,
    );
    const version = await client1.timetableVersion.findUniqueOrThrow({
      where: { id: ids.ver1 },
    });

    expect(version.status).toBe('DRAFT');
  });

  it('serializes concurrent approve vs approve with at most one decision', async () => {
    const reqA = await requests1.create(ids.teacher, {
      eventId: ids.evt1,
      newDate: '2028-09-06',
      newPair: 3,
      scope: 'ONCE',
      reason: 'Need Wednesday',
    });

    const outcomes = await Promise.allSettled([
      requests1.approve(reqA.id, ids.admin),
      requests2.approve(reqA.id, ids.admin),
    ]);

    expect(
      outcomes.filter((outcome) => outcome.status === 'fulfilled'),
    ).toHaveLength(1);

    const rejected = outcomes.filter(
      (outcome) => outcome.status === 'rejected',
    );

    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(ConflictException);

    const saved = await client1.timetableRescheduleRequest.findUnique({
      where: { id: reqA.id },
    });
    const audits = await client1.timetableRescheduleAudit.count({
      where: { requestId: reqA.id },
    });

    expect(saved?.status).toBe('APPROVED');
    expect(audits).toBe(1);
  });

  it('serializes concurrent approve vs reject with at most one decision', async () => {
    const reqA = await requests1.create(ids.teacher, {
      eventId: ids.evt1,
      newDate: '2028-09-06',
      newPair: 3,
      scope: 'ONCE',
      reason: 'Need Wednesday',
    });

    const outcomes = await Promise.allSettled([
      requests1.approve(reqA.id, ids.admin),
      requests2.reject(reqA.id, ids.admin, 'Cannot approve'),
    ]);

    expect(
      outcomes.filter((outcome) => outcome.status === 'fulfilled'),
    ).toHaveLength(1);

    const rejected = outcomes.filter(
      (outcome) => outcome.status === 'rejected',
    );

    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(ConflictException);

    const saved = await client1.timetableRescheduleRequest.findUnique({
      where: { id: reqA.id },
    });
    const audits = await client1.timetableRescheduleAudit.count({
      where: { requestId: reqA.id },
    });

    const event = await client1.timetableEvent.findUniqueOrThrow({
      where: { id: ids.evt1 },
    });
    const finalState = {
      status: saved?.status,
      audits,
      date: toIsoDateString(event.date),
      pair: event.pair,
    };

    // The fulfilled call decides which of the two terminal states must be stored.
    expect(finalState).toEqual(
      outcomes[0].status === 'fulfilled'
        ? { status: 'APPROVED', audits: 1, date: '2028-09-06', pair: 3 }
        : { status: 'REJECTED', audits: 0, date: '2028-09-04', pair: 1 },
    );
  });

  it('serializes concurrent publication vs a conflicting move', async () => {
    // Keep ver1 to plan1 only, so publishing the plan2 draft cannot archive evt1's version.
    await client1.timetableEvent.delete({ where: { id: ids.evt2 } });
    await client1.timetableVersion.create({
      data: {
        id: ids.ver2,
        semesterCalendarId: ids.calendar,
        status: 'DRAFT',
        createdById: ids.admin,
        events: {
          create: [
            {
              id: ids.evtDraft,
              teachingAssignmentId: ids.assign2,
              teacherIdSnapshot: ids.teacher,
              stableKey: `${ids.assign2}:2028-09-06:4`,
              date: new Date('2028-09-06'),
              pair: 4,
              pairSpan: 1,
            },
          ],
        },
      },
    });

    const [publication, move] = await Promise.allSettled([
      generation1.publishTimetableVersion(ids.ver2),
      rescheduling2.reschedule(
        {
          eventId: ids.evt1,
          newDate: '2028-09-06',
          newPair: 4,
          scope: 'ONCE',
          reason: 'Clash',
        },
        ids.admin,
      ),
    ]);
    const isPublicationWinner = publication.status === 'fulfilled';
    const loser = isPublicationWinner ? move : publication;

    expect([publication.status, move.status].sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect((loser as PromiseRejectedResult).reason).toBeInstanceOf(
      ConflictException,
    );
    expect(
      isPublicationWinner
        ? [
            'Rescheduling creates timetable conflicts',
            'Timetable changed concurrently; retry the operation',
          ]
        : [
            'Timetable version has conflicts and cannot be published',
            'Timetable changed concurrently; retry publishing',
          ],
    ).toContain((loser as PromiseRejectedResult).reason.message);

    const draftVersion = await client1.timetableVersion.findUniqueOrThrow({
      where: { id: ids.ver2 },
    });
    const targetEvent = await client1.timetableEvent.findUniqueOrThrow({
      where: { id: ids.evt1 },
      include: { timetableVersion: true },
    });

    expect(draftVersion.status).toBe(
      isPublicationWinner ? 'PUBLISHED' : 'DRAFT',
    );
    expect(targetEvent.timetableVersion.status).toBe('PUBLISHED');
    expect(targetEvent).toMatchObject(
      isPublicationWinner
        ? { date: new Date('2028-09-04'), pair: 1 }
        : { date: new Date('2028-09-06'), pair: 4 },
    );
  });

  it('serializes concurrent calendar shortening vs a late move', async () => {
    const [shortening, move] = await Promise.allSettled([
      catalog1.configureSemesterCalendar({
        academicYear: '2028/2029',
        semester: 1,
        startDate: '2028-09-04',
        teachingWeeks: 14,
      }),
      rescheduling2.reschedule(
        {
          eventId: ids.evt1,
          newDate: '2028-12-18',
          newPair: 1,
          scope: 'ONCE',
          reason: 'Late week 16',
        },
        ids.admin,
      ),
    ]);
    const isShorteningWinner = shortening.status === 'fulfilled';

    expect([shortening.status, move.status].sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);

    if (isShorteningWinner) {
      const reason = (move as PromiseRejectedResult).reason;
      const isOutsideCalendar =
        reason instanceof BadRequestException &&
        reason.message === 'Invalid rescheduling proposal' &&
        (reason.getResponse() as { code?: string }).code ===
          RESCHEDULE_ERROR.OUTSIDE_CALENDAR;
      const isSerializationLoss =
        reason instanceof ConflictException &&
        reason.message ===
          'Timetable changed concurrently; retry the operation';

      expect(isOutsideCalendar || isSerializationLoss).toBe(true);
    } else {
      const reason = (shortening as PromiseRejectedResult).reason;

      expect(reason).toBeInstanceOf(ConflictException);
      expect([
        'Calendar change would exclude published classes',
        'Calendar changed concurrently; retry saving',
      ]).toContain(reason.message);
    }

    const calendar = await client1.semesterCalendar.findUniqueOrThrow({
      where: { id: ids.calendar },
    });
    const targetEvent = await client1.timetableEvent.findUniqueOrThrow({
      where: { id: ids.evt1 },
    });

    expect(calendar.teachingWeeks).toBe(isShorteningWinner ? 14 : 16);
    expect(targetEvent.date).toEqual(
      new Date(isShorteningWinner ? '2028-09-04' : '2028-12-18'),
    );
  });
});
