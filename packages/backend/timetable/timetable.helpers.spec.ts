import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type {
  AcademicSubgroup,
  SemesterCalendar,
  TimetableEvent,
} from '@universe/database';
import {
  assertCalendarExists,
  buildGroupIds,
  dateWindowWhere,
  loadConfirmedUnavailability,
  parseAutomaticMakeupDays,
  parseMakeupSaturdayDates,
  parseMakeupSaturdays,
  resolveSubgroupTarget,
  toIsoDateString,
  toScheduledEvent,
  toTeachingAssignmentResponse,
  type TeachingAssignmentWithDetails,
} from './timetable.helpers';

describe('toIsoDateString and buildGroupIds', () => {
  it('formats Date instances and ISO strings to YYYY-MM-DD', () => {
    expect(toIsoDateString(new Date('2026-09-07T12:34:56.000Z'))).toBe(
      '2026-09-07',
    );
    expect(toIsoDateString('2026-09-08T00:00:00.000Z')).toBe('2026-09-08');
  });

  it('deduplicates group IDs from direct group, subgroup, and stream groups', () => {
    expect(buildGroupIds(null)).toEqual([]);
    expect(
      buildGroupIds({
        groupId: 'group-1',
        subgroup: { academicGroupId: 'group-1' },
        stream: { groups: [{ id: 'group-1' }, { id: 'group-2' }] },
      } as unknown as Parameters<typeof buildGroupIds>[0]),
    ).toEqual(['group-1', 'group-2']);
  });
});

describe('toTeachingAssignmentResponse', () => {
  it('maps populated relations and preserves nullable fields', () => {
    const populated = {
      id: 'assign-1',
      curriculumPlanId: 'plan-1',
      disciplineTitle: 'Algorithms',
      teachingType: 'LECTURE',
      academicHours: 32,
      teacherId: 'teacher-1',
      isSaturdayOnly: false,
      hasLateSlotAuthorization: true,
      groupId: 'group-1',
      subgroupId: 'sub-1',
      streamId: 'stream-1',
      meetingUrl: 'https://meet.example.com/room',
      teacher: { id: 'teacher-1', name: 'Dr. Smith', roles: ['TEACHER'] },
      group: {
        id: 'group-1',
        code: 'KI-31',
        degreeLevel: 'BACHELOR',
        studyForm: 'FULL_TIME',
        entryYear: 2024,
        academicYear: 3,
      },
      subgroup: {
        id: 'sub-1',
        name: 'Subgroup 1',
        academicGroupId: 'group-1',
      },
      stream: { id: 'stream-1', name: 'CS Stream' },
    } as unknown as TeachingAssignmentWithDetails;

    expect(toTeachingAssignmentResponse(populated)).toEqual({
      id: 'assign-1',
      curriculumPlanId: 'plan-1',
      disciplineTitle: 'Algorithms',
      teachingType: 'LECTURE',
      academicHours: 32,
      teacherId: 'teacher-1',
      isSaturdayOnly: false,
      hasLateSlotAuthorization: true,
      groupId: 'group-1',
      subgroupId: 'sub-1',
      streamId: 'stream-1',
      meetingUrl: 'https://meet.example.com/room',
      teacher: { id: 'teacher-1', name: 'Dr. Smith', roles: ['TEACHER'] },
      group: {
        id: 'group-1',
        code: 'KI-31',
        degreeLevel: 'BACHELOR',
        studyForm: 'FULL_TIME',
        entryYear: 2024,
        academicYear: 3,
      },
      subgroup: {
        id: 'sub-1',
        name: 'Subgroup 1',
        academicGroupId: 'group-1',
      },
      stream: { id: 'stream-1', name: 'CS Stream' },
    });

    const minimal = {
      ...populated,
      teacher: null,
      group: null,
      subgroup: null,
      stream: null,
      groupId: null,
      subgroupId: null,
      streamId: null,
      meetingUrl: null,
    } as unknown as TeachingAssignmentWithDetails;

    expect(toTeachingAssignmentResponse(minimal)).toMatchObject({
      teacher: undefined,
      group: null,
      subgroup: null,
      stream: null,
    });
  });
});

describe('parseMakeupSaturdays', () => {
  const calendar = {
    makeupSaturdays: [
      { date: '2027-10-09', followsWeekday: 3 },
      { date: '2027-10-16' },
      { followsWeekday: 2 },
      { date: 'not-a-date', followsWeekday: 2 },
      { date: '2027-10-23', followsWeekday: 6 },
      { date: '2027-10-30', followsWeekday: 1.5 },
    ],
  } as unknown as SemesterCalendar;

  it('combines manual and version-specific automatic dates without changing the calendar', () => {
    expect(parseMakeupSaturdayDates(null, ['2026-09-12'])).toEqual(
      new Set(['2026-09-12']),
    );
    expect(parseMakeupSaturdayDates(null)).toEqual(new Set());
  });

  it('keeps valid followsWeekday, defaults omitted weekday to Monday, and ignores invalid entries', () => {
    expect(parseMakeupSaturdays(calendar)).toEqual([
      { date: '2027-10-09', followsWeekday: 3 },
      { date: '2027-10-16', followsWeekday: 1 },
    ]);
    expect(parseMakeupSaturdayDates(calendar)).toEqual(
      new Set(['2027-10-09', '2027-10-16']),
    );
  });

  it('returns nothing without a calendar', () => {
    expect(parseMakeupSaturdays(null)).toEqual([]);
  });
});

describe('parseAutomaticMakeupDays', () => {
  it('reloads valid source dates without taking the target week parity', () => {
    const entries = [{ date: '2026-09-12', sourceDate: '2026-12-21' }];

    expect(parseAutomaticMakeupDays(entries)).toEqual(entries);
    expect(parseAutomaticMakeupDays([])).toEqual([]);
    expect(parseAutomaticMakeupDays()).toEqual([]);
  });

  it.each([
    null,
    { date: '2026-09-12' },
    ['not-an-object'],
    [null],
    [['nested-array']],
    [{ date: '2026-09-12', sourceDate: '2026-12-27' }],
    [{ date: '2026-09-14', sourceDate: '2026-12-21' }],
    [{ date: '2026-02-30', sourceDate: '2026-12-21' }],
    [
      { date: '2026-09-12', sourceDate: '2026-12-21' },
      { date: '2026-09-12', sourceDate: '2026-12-22' },
    ],
    [
      { date: '2026-09-12', sourceDate: '2026-12-21' },
      { date: '2026-09-19', sourceDate: '2026-12-21' },
    ],
  ])('rejects malformed or duplicate saved templates %p', (value) => {
    expect(() => parseAutomaticMakeupDays(value)).toThrow(ConflictException);
  });
});

describe('toScheduledEvent and dateWindowWhere', () => {
  it('maps a valid timetable event using snapshots and assignment relations', () => {
    const event = {
      id: 'evt-1',
      teachingAssignmentId: 'assign-1',
      date: new Date('2026-09-12T00:00:00.000Z'),
      pair: 2,
      pairSpan: 1,
      teachingTypeSnapshot: null,
      disciplineTitleSnapshot: null,
      teacherIdSnapshot: 'teacher-1',
      teachingAssignment: {
        teachingType: 'PRACTICAL',
        disciplineTitle: 'Linear Algebra',
        groupId: 'group-1',
        subgroupId: 'sub-1',
        streamId: 'stream-1',
        hasLateSlotAuthorization: true,
        isSaturdayOnly: false,
        curriculumPlan: { studySemester: 3 },
      },
    } as unknown as Parameters<typeof toScheduledEvent>[0];

    expect(toScheduledEvent(event, new Set(['2026-09-12']))).toEqual({
      id: 'evt-1',
      teachingAssignmentId: 'assign-1',
      disciplineTitle: 'Linear Algebra',
      teachingType: 'PRACTICAL',
      teacherId: 'teacher-1',
      groupIds: ['group-1'],
      date: '2026-09-12',
      pair: 2,
      pairSpan: 1,
      subgroupId: 'sub-1',
      streamId: 'stream-1',
      hasLateSlotAuthorization: true,
      isSaturdayOnly: false,
      isMakeupSaturday: true,
      studySemester: 3,
    });
  });

  it('falls back to empty disciplineTitle and undefined optional fields when assignment is absent', () => {
    const event = {
      id: 'evt-2',
      teachingAssignmentId: 'assign-2',
      date: '2026-09-14',
      pair: 1,
      pairSpan: 2,
      teachingTypeSnapshot: 'LECTURE',
      disciplineTitleSnapshot: null,
      teacherIdSnapshot: null,
      teachingAssignment: null,
    } as unknown as Parameters<typeof toScheduledEvent>[0];

    expect(toScheduledEvent(event, new Set())).toEqual({
      id: 'evt-2',
      teachingAssignmentId: 'assign-2',
      disciplineTitle: '',
      teachingType: 'LECTURE',
      teacherId: undefined,
      groupIds: [],
      date: '2026-09-14',
      pair: 1,
      pairSpan: 2,
      subgroupId: undefined,
      streamId: undefined,
      hasLateSlotAuthorization: undefined,
      isSaturdayOnly: undefined,
      isMakeupSaturday: false,
      studySemester: undefined,
    });
  });

  it('throws ConflictException when an event is missing teachingType', () => {
    const malformedEvent = {
      id: 'evt-1',
      teachingAssignmentId: 'assign-1',
      date: new Date('2026-09-07'),
      pair: 1,
      pairSpan: 1,
      teachingTypeSnapshot: null,
      disciplineTitleSnapshot: 'Math',
      teacherIdSnapshot: null,
      teachingAssignment: null,
    } as unknown as TimetableEvent;

    expect(() => toScheduledEvent(malformedEvent, new Set())).toThrow(
      ConflictException,
    );
  });

  it('builds half-open date windows', () => {
    const start = new Date('2026-09-07');
    const end = new Date('2026-12-28');

    expect(dateWindowWhere(start, end)).toEqual({ gte: start, lt: end });
  });
});

describe('assertCalendarExists', () => {
  it('returns the calendar when found', async () => {
    const calendar = { id: 'cal-1' } as SemesterCalendar;
    const db = {
      semesterCalendar: {
        findUnique: jest.fn().mockResolvedValue(calendar),
      },
    };

    await expect(assertCalendarExists(db, 'cal-1')).resolves.toBe(calendar);
  });

  it('throws NotFoundException when calendar is missing', async () => {
    const db = {
      semesterCalendar: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
    };

    await expect(assertCalendarExists(db, 'missing')).rejects.toThrow(
      NotFoundException,
    );
  });
});

describe('resolveSubgroupTarget', () => {
  const subgroup = {
    id: 'sub-1',
    academicGroupId: 'group-1',
  } as AcademicSubgroup;

  it('returns groupId or null when subgroupId is omitted', async () => {
    const db = {
      academicSubgroup: {
        findUnique: jest.fn(),
      },
    };

    await expect(
      resolveSubgroupTarget({ db, groupId: 'group-1' }),
    ).resolves.toBe('group-1');
    await expect(resolveSubgroupTarget({ db })).resolves.toBeNull();
    expect(db.academicSubgroup.findUnique).not.toHaveBeenCalled();
  });

  it('throws BadRequestException when subgroup does not exist', async () => {
    const db = {
      academicSubgroup: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
    };

    await expect(
      resolveSubgroupTarget({ db, subgroupId: 'missing' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('throws BadRequestException when subgroup belongs to a different group', async () => {
    const db = {
      academicSubgroup: {
        findUnique: jest.fn().mockResolvedValue(subgroup),
      },
    };

    await expect(
      resolveSubgroupTarget({
        db,
        subgroupId: 'sub-1',
        groupId: 'group-other',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('resolves groupId from matching explicit groupId or subgroup parent', async () => {
    const db = {
      academicSubgroup: {
        findUnique: jest.fn().mockResolvedValue(subgroup),
      },
    };

    await expect(
      resolveSubgroupTarget({ db, subgroupId: 'sub-1', groupId: 'group-1' }),
    ).resolves.toBe('group-1');
    await expect(
      resolveSubgroupTarget({ db, subgroupId: 'sub-1' }),
    ).resolves.toBe('group-1');
  });
});

describe('loadConfirmedUnavailability', () => {
  it('loads confirmed records with and without date range filter', async () => {
    const findMany = jest.fn().mockResolvedValue([
      {
        teacherId: 'teacher-1',
        date: new Date('2026-09-10T00:00:00.000Z'),
        pair: 3,
        isConfirmed: true,
      },
    ]);
    const db = { teacherUnavailability: { findMany } };

    const allConfirmed = await loadConfirmedUnavailability(db);

    expect(findMany).toHaveBeenCalledWith({
      where: { isConfirmed: true },
    });
    expect(allConfirmed).toEqual([
      {
        teacherId: 'teacher-1',
        date: '2026-09-10',
        pair: 3,
        isConfirmed: true,
      },
    ]);

    const range = {
      gte: new Date('2026-09-01T00:00:00.000Z'),
      lt: new Date('2026-09-30T00:00:00.000Z'),
    };

    await loadConfirmedUnavailability(db, range);

    expect(findMany).toHaveBeenLastCalledWith({
      where: { isConfirmed: true, date: range },
    });
  });
});
