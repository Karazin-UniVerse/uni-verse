import { ValidationPipe } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { TeachingType } from '@universe/database';
import { VALIDATION_PIPE_OPTIONS } from '../../constants/validation';
import {
  AdjustDraftSlotDto,
  ConfirmTeacherUnavailabilityDto,
  CreateAcademicGroupDto,
  CreateCurriculumPlanDto,
  CreateSemesterCalendarDto,
  CreateTeacherUnavailabilityDto,
  CreateTeachingAssignmentDto,
  GenerateTimetableDto,
  GetSemesterCalendarQueryDto,
  ListTeachingAssignmentsQueryDto,
  MakeupSaturdayDto,
  RescheduleEventDto,
  SaveSlotPreferencesDto,
  UpdateMeetingUrlDto,
  UpdateTeachingAssignmentDto,
} from './index';

const PLAN_UUID = '123e4567-e89b-12d3-a456-426614174000';
const TEACHER_UUID = '123e4567-e89b-12d3-a456-426614174001';
const GROUP_UUID = '123e4567-e89b-12d3-a456-426614174002';
const SUBGROUP_UUID = '123e4567-e89b-12d3-a456-426614174003';
const STREAM_UUID = '123e4567-e89b-12d3-a456-426614174004';

describe('Timetable DTOs', () => {
  const pipe = new ValidationPipe(VALIDATION_PIPE_OPTIONS);

  it('should preserve explicit nulls when clearing optional nullable assignment fields', async () => {
    const result = await pipe.transform(
      { teacherId: null, subgroupId: null, groupId: GROUP_UUID },
      { type: 'body', metatype: UpdateTeachingAssignmentDto },
    );

    expect(result.teacherId).toBeNull();
    expect(result.subgroupId).toBeNull();
  });

  describe('CreateAcademicGroupDto', () => {
    const validGroup = {
      code: 'CS-101',
      degreeLevel: 'BACHELOR',
      studyForm: 'FULL_TIME',
      entryYear: 2026,
      academicYear: '2026/2027',
      subgroups: ['A', 'B'],
    };

    it('should validate and trim a correct group payload', async () => {
      const result = await pipe.transform(
        {
          ...validGroup,
          code: '  CS-101  ',
          subgroups: [' A ', 'B'],
        },
        { type: 'body', metatype: CreateAcademicGroupDto },
      );

      expect(result.code).toBe('CS-101');
      expect(result.subgroups).toEqual(['A', 'B']);
    });

    it('should reject boolean entryYear and out-of-range entryYear', async () => {
      await expect(
        pipe.transform(
          { ...validGroup, entryYear: true },
          { type: 'body', metatype: CreateAcademicGroupDto },
        ),
      ).rejects.toMatchObject({ status: 400 });

      await expect(
        pipe.transform(
          { ...validGroup, entryYear: 1989 },
          { type: 'body', metatype: CreateAcademicGroupDto },
        ),
      ).rejects.toMatchObject({ status: 400 });

      await expect(
        pipe.transform(
          { ...validGroup, entryYear: 2101 },
          { type: 'body', metatype: CreateAcademicGroupDto },
        ),
      ).rejects.toMatchObject({ status: 400 });
    });

    it('should reject invalid enums, academicYear, duplicate subgroups, blank subgroup, and oversized subgroups', async () => {
      for (const override of [
        { degreeLevel: 'bachelor' },
        { degreeLevel: 'SPECIALIST' },
        { studyForm: 'full_time' },
        { studyForm: 'REMOTE' },
        { academicYear: '2026-2027' },
        { academicYear: '2026/2020' },
        { academicYear: '2026/2026' },
        { subgroups: ['A', 'A'] },
        { subgroups: ['  '] },
        { subgroups: null },
        {
          subgroups: Array.from({ length: 21 }, (_, index) => `S-${index}`),
        },
      ]) {
        await expect(
          pipe.transform(
            { ...validGroup, ...override },
            { type: 'body', metatype: CreateAcademicGroupDto },
          ),
        ).rejects.toMatchObject({ status: 400 });
      }
    });
  });

  describe('CreateTeachingAssignmentDto', () => {
    const validAssignment = {
      curriculumPlanId: PLAN_UUID,
      disciplineTitle: 'Discrete Mathematics',
      teachingType: TeachingType.LECTURE,
      academicHours: 32,
      teacherId: TEACHER_UUID,
      groupId: GROUP_UUID,
      isSaturdayOnly: false,
      hasLateSlotAuthorization: false,
    };

    it('should validate a correct assignment payload', () => {
      const dto = plainToInstance(CreateTeachingAssignmentDto, validAssignment);

      expect(validateSync(dto)).toEqual([]);
    });

    it('should validate when subgroupId or streamId is provided instead of groupId, including groupId: null', () => {
      const subgroupDto = plainToInstance(CreateTeachingAssignmentDto, {
        ...validAssignment,
        groupId: undefined,
        subgroupId: SUBGROUP_UUID,
      });
      const subgroupWithNullGroupDto = plainToInstance(
        CreateTeachingAssignmentDto,
        {
          ...validAssignment,
          groupId: null,
          subgroupId: SUBGROUP_UUID,
        },
      );
      const streamDto = plainToInstance(CreateTeachingAssignmentDto, {
        ...validAssignment,
        groupId: null,
        streamId: STREAM_UUID,
      });

      expect(validateSync(subgroupDto)).toEqual([]);
      expect(validateSync(subgroupWithNullGroupDto)).toEqual([]);
      expect(validateSync(streamDto)).toEqual([]);
    });

    it('should reject when none of groupId, subgroupId, or streamId is provided', () => {
      const dto = plainToInstance(CreateTeachingAssignmentDto, {
        ...validAssignment,
        groupId: undefined,
        subgroupId: undefined,
        streamId: undefined,
      });

      const errors = validateSync(dto);

      expect(errors).toEqual([
        expect.objectContaining({ property: 'groupId' }),
      ]);
    });

    it('should reject null on non-nullable booleans isSaturdayOnly and hasLateSlotAuthorization', () => {
      expect(
        validateSync(
          plainToInstance(CreateTeachingAssignmentDto, {
            ...validAssignment,
            isSaturdayOnly: null,
          }),
        ),
      ).toEqual([expect.objectContaining({ property: 'isSaturdayOnly' })]);

      expect(
        validateSync(
          plainToInstance(CreateTeachingAssignmentDto, {
            ...validAssignment,
            hasLateSlotAuthorization: null,
          }),
        ),
      ).toEqual([
        expect.objectContaining({ property: 'hasLateSlotAuthorization' }),
      ]);
    });

    it('should reject non-UUID identifiers and blank disciplineTitle', () => {
      expect(
        validateSync(
          plainToInstance(CreateTeachingAssignmentDto, {
            ...validAssignment,
            curriculumPlanId: 'not-a-uuid',
          }),
        ),
      ).toEqual([expect.objectContaining({ property: 'curriculumPlanId' })]);

      expect(
        validateSync(
          plainToInstance(CreateTeachingAssignmentDto, {
            ...validAssignment,
            disciplineTitle: '   ',
          }),
        ),
      ).toEqual([expect.objectContaining({ property: 'disciplineTitle' })]);
    });

    it('should validate a correct assignment payload with HTTPS meetingUrl and reject HTTP', () => {
      const httpDto = plainToInstance(CreateTeachingAssignmentDto, {
        ...validAssignment,
        meetingUrl: 'http://example.com/room-1',
      });
      const httpsDto = plainToInstance(CreateTeachingAssignmentDto, {
        ...validAssignment,
        meetingUrl: 'https://teams.microsoft.com/l/meetup-join/123',
      });

      expect(validateSync(httpDto)).toEqual([
        expect.objectContaining({ property: 'meetingUrl' }),
      ]);
      expect(validateSync(httpsDto)).toEqual([]);
    });

    it.each([0, -2, 1, 3, 33, 401, 402])(
      'should reject invalid academic hours %d (must be even integer in 2..400)',
      (academicHours) => {
        const dto = plainToInstance(CreateTeachingAssignmentDto, {
          ...validAssignment,
          academicHours,
        });

        const errors = validateSync(dto);

        expect(errors).toEqual([
          expect.objectContaining({ property: 'academicHours' }),
        ]);
      },
    );

    it('should reject invalid teaching type', () => {
      const dto = plainToInstance(CreateTeachingAssignmentDto, {
        ...validAssignment,
        teachingType: 'INVALID_TYPE',
      });

      const errors = validateSync(dto);

      expect(errors).toEqual([
        expect.objectContaining({ property: 'teachingType' }),
      ]);
    });

    it.each([
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'ftp://example.com/meeting',
      'not-a-url',
      'example.com/meeting',
      `https://example.com/${'a'.repeat(2040)}`,
    ])('should reject invalid or overly long meetingUrl %s', (invalidUrl) => {
      const dto = plainToInstance(CreateTeachingAssignmentDto, {
        ...validAssignment,
        meetingUrl: invalidUrl,
      });

      const errors = validateSync(dto);

      expect(errors).toEqual([
        expect.objectContaining({ property: 'meetingUrl' }),
      ]);
    });
  });

  describe('UpdateTeachingAssignmentDto', () => {
    it('should validate valid update with https meetingUrl and clearing with null or empty string', () => {
      expect(
        validateSync(
          plainToInstance(UpdateTeachingAssignmentDto, {
            meetingUrl: 'https://meet.google.com/xyz-abc-def',
          }),
        ),
      ).toEqual([]);
      expect(
        validateSync(
          plainToInstance(UpdateTeachingAssignmentDto, { meetingUrl: null }),
        ),
      ).toEqual([]);
      expect(
        validateSync(
          plainToInstance(UpdateTeachingAssignmentDto, { meetingUrl: '' }),
        ),
      ).toEqual([]);
    });

    it('should validate UUID when groupId is non-null and allow groupId: null', () => {
      expect(
        validateSync(
          plainToInstance(UpdateTeachingAssignmentDto, { groupId: null }),
        ),
      ).toEqual([]);
      expect(
        validateSync(
          plainToInstance(UpdateTeachingAssignmentDto, { groupId: GROUP_UUID }),
        ),
      ).toEqual([]);
      expect(
        validateSync(
          plainToInstance(UpdateTeachingAssignmentDto, {
            groupId: 'not-a-uuid',
          }),
        ),
      ).toEqual([expect.objectContaining({ property: 'groupId' })]);
    });

    it.each([
      'http://example.com/room-1',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'ftp://example.com/meeting',
      'just-text',
      `https://example.com/${'a'.repeat(2040)}`,
    ])('should reject invalid meetingUrl %s', (invalidUrl) => {
      const dto = plainToInstance(UpdateTeachingAssignmentDto, {
        meetingUrl: invalidUrl,
      });

      const errors = validateSync(dto);

      expect(errors).toEqual([
        expect.objectContaining({ property: 'meetingUrl' }),
      ]);
    });
  });

  describe('UpdateMeetingUrlDto', () => {
    it('clears meetingUrl only with an explicit null', () => {
      expect(
        validateSync(
          plainToInstance(UpdateMeetingUrlDto, { meetingUrl: null }),
        ),
      ).toEqual([]);

      for (const body of [{}, { meetingUrl: '' }]) {
        expect(
          validateSync(plainToInstance(UpdateMeetingUrlDto, body)),
        ).toEqual([expect.objectContaining({ property: 'meetingUrl' })]);
      }
    });

    it('rejects a meetingUrl with embedded credentials', () => {
      const dto = plainToInstance(UpdateMeetingUrlDto, {
        meetingUrl: 'https://meet.google.com@attacker.example/room',
      });

      expect(validateSync(dto)).toEqual([
        expect.objectContaining({ property: 'meetingUrl' }),
      ]);
    });

    it('should reject http:// and meetingUrl exceeding 2048 characters', () => {
      const httpDto = plainToInstance(UpdateMeetingUrlDto, {
        meetingUrl: 'http://example.com/room-1',
      });
      const longDto = plainToInstance(UpdateMeetingUrlDto, {
        meetingUrl: `https://example.com/${'a'.repeat(2040)}`,
      });

      expect(validateSync(httpDto)).toEqual([
        expect.objectContaining({ property: 'meetingUrl' }),
      ]);
      expect(validateSync(longDto)).toEqual([
        expect.objectContaining({ property: 'meetingUrl' }),
      ]);
    });
  });

  describe('GenerateTimetableDto', () => {
    it('should validate valid maxCandidates (1..5) and timeoutMs (1..10000)', () => {
      const dto = plainToInstance(GenerateTimetableDto, {
        maxCandidates: 5,
        timeoutMs: 10000,
      });

      expect(validateSync(dto)).toEqual([]);
    });

    it.each([0, 6, -1])(
      'should reject invalid maxCandidates %d',
      (maxCandidates) => {
        const dto = plainToInstance(GenerateTimetableDto, { maxCandidates });

        expect(validateSync(dto)).toEqual([
          expect.objectContaining({ property: 'maxCandidates' }),
        ]);
      },
    );

    it('accepts the compact Saturdays flag and rejects null or non-boolean values', () => {
      expect(
        validateSync(
          plainToInstance(GenerateTimetableDto, { compactSaturdays: true }),
        ),
      ).toEqual([]);
      expect(
        validateSync(
          plainToInstance(GenerateTimetableDto, { compactSaturdays: 'yes' }),
        ),
      ).toEqual([expect.objectContaining({ property: 'compactSaturdays' })]);
      expect(
        validateSync(
          plainToInstance(GenerateTimetableDto, { compactSaturdays: null }),
        ),
      ).toEqual([expect.objectContaining({ property: 'compactSaturdays' })]);
    });

    it.each([0, 10001, -10])(
      'should reject invalid timeoutMs %d',
      (timeoutMs) => {
        const dto = plainToInstance(GenerateTimetableDto, { timeoutMs });

        expect(validateSync(dto)).toEqual([
          expect.objectContaining({ property: 'timeoutMs' }),
        ]);
      },
    );
  });

  describe('CreateSemesterCalendarDto', () => {
    const validCalendar = {
      academicYear: '2026/2027',
      semester: 1,
      startDate: '2026-09-01',
      teachingWeeks: 16,
      excludedDates: ['2026-10-14'],
      makeupSaturdays: [{ date: '2026-10-24', followsWeekday: 3 }],
    };

    it('should validate a correct semester calendar payload', () => {
      const dto = plainToInstance(CreateSemesterCalendarDto, validCalendar);

      expect(validateSync(dto)).toEqual([]);
    });

    it('should reject semester outside 1..2, teachingWeeks > 52, invalid academicYear, and null optionals', () => {
      for (const override of [
        { semester: 3 },
        { teachingWeeks: 53 },
        { academicYear: '2026-2027' },
        { academicYear: '2026/2020' },
        { academicYear: '2026/2026' },
        { excludedDates: null },
        { makeupSaturdays: null },
      ]) {
        const dto = plainToInstance(CreateSemesterCalendarDto, {
          ...validCalendar,
          ...override,
        });

        expect(validateSync(dto).length).toBeGreaterThan(0);
      }
    });

    it('should reject invalid makeup Saturday weekday', () => {
      const dto = plainToInstance(CreateSemesterCalendarDto, {
        ...validCalendar,
        makeupSaturdays: [{ date: '2026-10-24', followsWeekday: 6 }],
      });

      const errors = validateSync(dto);

      expect(errors).toHaveLength(1);
      expect(errors[0].property).toBe('makeupSaturdays');
    });

    it.each([
      '2026-09-01T00:00:00.000Z',
      '2026-09-01 10:00:00',
      '01-09-2026',
      '2026/09/01',
      '2026-02-30',
      '2026-13-01',
      '2026-04-31',
    ])('should reject timestamp or impossible startDate %s', (invalidDate) => {
      const dto = plainToInstance(CreateSemesterCalendarDto, {
        ...validCalendar,
        startDate: invalidDate,
      });

      const errors = validateSync(dto);

      expect(errors).toEqual([
        expect.objectContaining({ property: 'startDate' }),
      ]);
    });

    it.each([
      ['2026-10-14T10:00:00.000Z'],
      ['2026-02-30'],
      ['2026-13-40'],
      ['not-a-date'],
    ])(
      'should reject timestamp or impossible excludedDates %s',
      (excludedDates) => {
        const dto = plainToInstance(CreateSemesterCalendarDto, {
          ...validCalendar,
          excludedDates,
        });

        const errors = validateSync(dto);

        expect(errors).toEqual([
          expect.objectContaining({ property: 'excludedDates' }),
        ]);
      },
    );
  });

  describe('MakeupSaturdayDto', () => {
    it('should validate valid makeup Saturday', () => {
      const dto = plainToInstance(MakeupSaturdayDto, {
        date: '2026-10-24',
        followsWeekday: 2,
      });

      expect(validateSync(dto)).toEqual([]);
    });

    it.each([
      '2026-10-24T00:00:00.000Z',
      '2026-10-24 14:00:00',
      '2026-02-30',
      '2026-11-31',
    ])('should reject timestamp or impossible date %s', (invalidDate) => {
      const dto = plainToInstance(MakeupSaturdayDto, {
        date: invalidDate,
        followsWeekday: 2,
      });

      const errors = validateSync(dto);

      expect(errors).toEqual([expect.objectContaining({ property: 'date' })]);
    });
  });

  describe('CreateTeacherUnavailabilityDto', () => {
    it('should validate and trim reason on unavailability request', async () => {
      const result = await pipe.transform(
        {
          date: '2026-10-12',
          pair: 3,
          reason: '  Conference presentation  ',
        },
        { type: 'body', metatype: CreateTeacherUnavailabilityDto },
      );

      expect(result.reason).toBe('Conference presentation');
    });

    it('should reject invalid pair number, null reason, and reason over 500 chars', () => {
      expect(
        validateSync(
          plainToInstance(CreateTeacherUnavailabilityDto, {
            date: '2026-10-12',
            pair: 8,
          }),
        ),
      ).toEqual([expect.objectContaining({ property: 'pair' })]);

      expect(
        validateSync(
          plainToInstance(CreateTeacherUnavailabilityDto, {
            date: '2026-10-12',
            pair: 2,
            reason: null,
          }),
        ),
      ).toEqual([expect.objectContaining({ property: 'reason' })]);

      expect(
        validateSync(
          plainToInstance(CreateTeacherUnavailabilityDto, {
            date: '2026-10-12',
            pair: 2,
            reason: 'x'.repeat(501),
          }),
        ),
      ).toEqual([expect.objectContaining({ property: 'reason' })]);
    });

    it.each([
      '2026-10-12T08:30:00.000Z',
      '2026-10-12 08:30:00',
      '2026-02-30',
      '2026-13-05',
    ])('should reject timestamp or impossible date %s', (invalidDate) => {
      const dto = plainToInstance(CreateTeacherUnavailabilityDto, {
        date: invalidDate,
        pair: 2,
      });

      const errors = validateSync(dto);

      expect(errors).toEqual([expect.objectContaining({ property: 'date' })]);
    });
  });

  describe('ConfirmTeacherUnavailabilityDto', () => {
    it('should validate and trim confirmation payload', async () => {
      const transformed = await pipe.transform(
        { isConfirmed: true, reason: '  Approved by Dean  ' },
        { type: 'body', metatype: ConfirmTeacherUnavailabilityDto },
      );

      expect(transformed).toEqual({
        isConfirmed: true,
        reason: 'Approved by Dean',
      });
    });

    it('should reject non-boolean confirmation status and null reason', async () => {
      await expect(
        pipe.transform(
          { isConfirmed: 'yes' },
          { type: 'body', metatype: ConfirmTeacherUnavailabilityDto },
        ),
      ).rejects.toMatchObject({ status: 400 });

      await expect(
        pipe.transform(
          { isConfirmed: true, reason: null },
          { type: 'body', metatype: ConfirmTeacherUnavailabilityDto },
        ),
      ).rejects.toMatchObject({ status: 400 });
    });
  });

  describe('ListTeachingAssignmentsQueryDto', () => {
    it('should validate valid UUID curriculumPlanId', () => {
      const dto = plainToInstance(ListTeachingAssignmentsQueryDto, {
        curriculumPlanId: PLAN_UUID,
      });

      expect(validateSync(dto)).toEqual([]);
    });

    it('should reject non-UUID curriculumPlanId', () => {
      const dto = plainToInstance(ListTeachingAssignmentsQueryDto, {
        curriculumPlanId: 'not-a-uuid',
      });

      const errors = validateSync(dto);

      expect(errors).toEqual([
        expect.objectContaining({ property: 'curriculumPlanId' }),
      ]);
    });
  });

  describe('GetSemesterCalendarQueryDto', () => {
    it('should validate valid query payload and transform semester to number', async () => {
      const transformed = await pipe.transform(
        { academicYear: '2026/2027', semester: '2' },
        { type: 'query', metatype: GetSemesterCalendarQueryDto },
      );

      expect(transformed).toEqual({
        academicYear: '2026/2027',
        semester: 2,
      });
    });

    it('should reject invalid academicYear, semester outside 1..2, and non-integer semester', async () => {
      for (const query of [
        { academicYear: '2026-2027', semester: '1' },
        { academicYear: '2026/2020', semester: '1' },
        { academicYear: '2026/2026', semester: '1' },
        { academicYear: '2026/2027', semester: '3' },
        { academicYear: '2026/2027', semester: 'invalid' },
      ]) {
        await expect(
          pipe.transform(query, {
            type: 'query',
            metatype: GetSemesterCalendarQueryDto,
          }),
        ).rejects.toMatchObject({ status: 400 });
      }
    });
  });

  describe('SaveSlotPreferencesDto', () => {
    it('should validate a valid slot preferences payload up to 35 slots', () => {
      const slots = Array.from({ length: 35 }, (_, index) => ({
        weekday: (index % 5) + 1,
        pair: Math.floor(index / 5) + 1,
        preference: index % 2 === 0 ? 'PREFERRED' : 'UNDESIRABLE',
      }));
      const dto = plainToInstance(SaveSlotPreferencesDto, { slots });

      expect(validateSync(dto)).toEqual([]);
    });

    it('should reject Saturday (weekday: 6) and arrays exceeding 35 items', () => {
      const saturdayDto = plainToInstance(SaveSlotPreferencesDto, {
        slots: [{ weekday: 6, pair: 1, preference: 'PREFERRED' }],
      });

      expect(validateSync(saturdayDto)).toHaveLength(1);

      const slots = Array.from({ length: 36 }, (_, index) => ({
        weekday: (index % 5) + 1,
        pair: Math.floor(index / 5) + 1,
        preference: 'PREFERRED',
      }));
      const tooManyDto = plainToInstance(SaveSlotPreferencesDto, { slots });

      expect(validateSync(tooManyDto)).toEqual([
        expect.objectContaining({ property: 'slots' }),
      ]);
    });

    it('should reject duplicate weekday/pair slots', () => {
      const dto = plainToInstance(SaveSlotPreferencesDto, {
        slots: [
          { weekday: 1, pair: 2, preference: 'PREFERRED' },
          { weekday: 1, pair: 2, preference: 'UNDESIRABLE' },
        ],
      });

      const errors = validateSync(dto);

      expect(errors).toHaveLength(1);
      expect(errors[0].property).toBe('slots');
    });

    it('should reject invalid weekday, pair, or preference value', () => {
      const dto = plainToInstance(SaveSlotPreferencesDto, {
        slots: [{ weekday: 7, pair: 0, preference: 'MAYBE' }],
      });

      const errors = validateSync(dto);

      expect(errors).toHaveLength(1);
      expect(
        errors[0].children?.[0].children?.map((error) => error.property),
      ).toEqual(expect.arrayContaining(['weekday', 'pair', 'preference']));
    });
  });

  describe('CreateCurriculumPlanDto', () => {
    const validPlan = {
      faculty: 'ННІ КН та ШІ',
      title: 'КН, 2 курс',
      academicYear: '2026/2027',
      semester: 1,
    };

    it('accepts a valid curriculum plan', () => {
      expect(
        validateSync(plainToInstance(CreateCurriculumPlanDto, validPlan)),
      ).toEqual([]);
    });

    it('accepts a study semester from 1 to 8', () => {
      const dto = plainToInstance(CreateCurriculumPlanDto, {
        ...validPlan,
        studySemester: 3,
      });

      expect(validateSync(dto)).toEqual([]);
    });

    it('rejects null on isDraft, blank trimmed title, and invalid academicYear', () => {
      for (const override of [
        { isDraft: null },
        { title: '   ' },
        { faculty: '   ' },
        { academicYear: 'bad' },
        { academicYear: '2026/2020' },
        { academicYear: '2026/2026' },
      ]) {
        expect(
          validateSync(
            plainToInstance(CreateCurriculumPlanDto, {
              ...validPlan,
              ...override,
            }),
          ).length,
        ).toBeGreaterThan(0);
      }
    });

    it.each([0, 9, 1.5])('rejects study semester %d', (studySemester) => {
      const dto = plainToInstance(CreateCurriculumPlanDto, {
        ...validPlan,
        studySemester,
      });

      expect(validateSync(dto)).toEqual([
        expect.objectContaining({ property: 'studySemester' }),
      ]);
    });
  });

  describe('AdjustDraftSlotDto', () => {
    const validSlot = {
      teachingAssignmentId: PLAN_UUID,
      fromWeekday: 1,
      fromPair: 1,
      toWeekday: 6,
      toPair: 7,
    };

    it('validates valid slot adjustment', () => {
      expect(
        validateSync(plainToInstance(AdjustDraftSlotDto, validSlot)),
      ).toEqual([]);
    });

    it.each([
      { teachingAssignmentId: 'bad-id' },
      { fromWeekday: 0 },
      { fromWeekday: 7 },
      { fromPair: 0 },
      { fromPair: 8 },
      { toWeekday: 7 },
      { toPair: 8 },
    ])('rejects invalid adjustment %o', (override) => {
      expect(
        validateSync(
          plainToInstance(AdjustDraftSlotDto, { ...validSlot, ...override }),
        ).length,
      ).toBeGreaterThan(0);
    });
  });

  describe('RescheduleEventDto', () => {
    const validReschedule = {
      newDate: '2027-10-05',
      newPair: 2,
      scope: 'ONCE',
      reason: 'Conference',
    };

    it('validates and trims valid reschedule payload', async () => {
      const result = await pipe.transform(
        { ...validReschedule, reason: '  Conference  ' },
        { type: 'body', metatype: RescheduleEventDto },
      );

      expect(result.reason).toBe('Conference');
    });

    it.each([
      { newDate: '2027-02-30' },
      { newPair: 0 },
      { newPair: 8 },
      { scope: 'ALL' },
      { reason: '   ' },
      { reason: 'x'.repeat(1001) },
    ])('rejects invalid reschedule payload %o', async (override) => {
      await expect(
        pipe.transform(
          { ...validReschedule, ...override },
          { type: 'body', metatype: RescheduleEventDto },
        ),
      ).rejects.toMatchObject({ status: 400 });
    });
  });
});
