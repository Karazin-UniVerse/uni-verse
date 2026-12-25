import type { ScheduleEventType } from '../types/index.ts';

export const ACADEMIC_HOURS_PER_PAIR = 2 as const;

export const DEFAULT_NOMINAL_WEEKS = 16 as const;

export const TIMETABLE_TIME_ZONE = 'Europe/Kyiv' as const;

export const TIMETABLE_STATUS = {
  DRAFT: 'DRAFT',
  PUBLISHED: 'PUBLISHED',
  ARCHIVED: 'ARCHIVED',
} as const;

export type TimetableStatus = (typeof TIMETABLE_STATUS)[keyof typeof TIMETABLE_STATUS];

export const RESCHEDULE_ERROR = {
  EVENT_NOT_FOUND: 'EVENT_NOT_FOUND',
  INVALID_TARGET: 'INVALID_TARGET',
  NO_CHANGE: 'NO_CHANGE',
  STARTED_EVENT: 'STARTED_EVENT',
  OUTSIDE_CALENDAR: 'OUTSIDE_CALENDAR',
} as const;

export type RescheduleError = (typeof RESCHEDULE_ERROR)[keyof typeof RESCHEDULE_ERROR];

export const RESCHEDULE_REQUEST_ERROR = {
  ALREADY_PENDING: 'A pending rescheduling request already exists for this event',
} as const;

export const SEMESTER_CALENDAR_ERROR = {
  CHANGED_CONCURRENTLY: 'Calendar changed concurrently; retry saving',
} as const;

export const GENERATE_TIMETABLE_ERROR = {
  NO_FEASIBLE_SOLUTION: 'NO_FEASIBLE_SOLUTION',
  TIMEOUT: 'TIMEOUT',
  INVALID_INPUT: 'INVALID_INPUT',
} as const;

export type GenerateTimetableErrorCode =
  (typeof GENERATE_TIMETABLE_ERROR)[keyof typeof GENERATE_TIMETABLE_ERROR];

export const ADJUST_SLOT_ERROR = {
  SOURCE_DAY_REGENERATION_REQUIRED: 'SOURCE_DAY_REGENERATION_REQUIRED',
} as const;

export type AdjustSlotError = (typeof ADJUST_SLOT_ERROR)[keyof typeof ADJUST_SLOT_ERROR];

export const RESCHEDULE_SCOPE = { ONCE: 'ONCE', SERIES: 'SERIES' } as const;

export type RescheduleScope = (typeof RESCHEDULE_SCOPE)[keyof typeof RESCHEDULE_SCOPE];

export const RESCHEDULE_REQUEST_STATUS = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
} as const;

export type RescheduleRequestStatus =
  (typeof RESCHEDULE_REQUEST_STATUS)[keyof typeof RESCHEDULE_REQUEST_STATUS];

export const MAX_RESCHEDULE_REASON_LENGTH = 1000 as const;
export const DEFAULT_RESCHEDULE_PAGE_SIZE = 20 as const;
export const MAX_RESCHEDULE_PAGE_SIZE = 100 as const;
/** Keeps `(page - 1) * pageSize` a small safe integer for the Prisma offset. */
export const MAX_RESCHEDULE_PAGE = 10_000 as const;

// Local bell schedule. A pair is 80 clock minutes but always counts as ACADEMIC_HOURS_PER_PAIR.
export const PAIR_SCHEDULE = {
  1: { start: '08:30', end: '09:50' },
  2: { start: '10:10', end: '11:30' },
  3: { start: '12:00', end: '13:20' },
  4: { start: '13:40', end: '15:00' },
  5: { start: '15:20', end: '16:40' },
  6: { start: '17:00', end: '18:20' },
  7: { start: '18:40', end: '20:00' },
} as const;

export type PairNumber = keyof typeof PAIR_SCHEDULE;

export const EXAM_PAIR_COUNT = 2 as const;

export const TIMETABLE_VALIDATION_ERROR = {
  INVALID_ACADEMIC_HOURS: 'INVALID_ACADEMIC_HOURS',
  ODD_ACADEMIC_HOURS: 'ODD_ACADEMIC_HOURS',
  INVALID_PAIR_OR_WEEK_COUNT: 'INVALID_PAIR_OR_WEEK_COUNT',
  UNSUPPORTED_PATTERN: 'UNSUPPORTED_PATTERN',
  INVALID_DATE: 'INVALID_DATE',
  INVALID_PAIR_NUMBER: 'INVALID_PAIR_NUMBER',
  INVALID_EXAM_START_PAIR: 'INVALID_EXAM_START_PAIR',
  INVALID_SEMESTER_CONFIG: 'INVALID_SEMESTER_CONFIG',
  INVALID_WEEKDAY: 'INVALID_WEEKDAY',
  INVALID_MAKEUP_SATURDAY: 'INVALID_MAKEUP_SATURDAY',
  SATURDAY_DISCIPLINE_MISMATCH: 'SATURDAY_DISCIPLINE_MISMATCH',
} as const;

export const TIMETABLE_WEEKDAY = {
  MONDAY: 1,
  TUESDAY: 2,
  WEDNESDAY: 3,
  THURSDAY: 4,
  FRIDAY: 5,
  SATURDAY: 6,
} as const;

export const SEMESTERS_PER_YEAR = 2 as const;
export const MAX_STUDY_SEMESTER = 8 as const;

// Study semesters 4-6 keep this slot free for the elective each student chooses.
export const ELECTIVE_RESERVED_STUDY_SEMESTERS = { FIRST: 4, LAST: 6 } as const;
export const ELECTIVE_RESERVED_SLOT = { WEEKDAY: TIMETABLE_WEEKDAY.WEDNESDAY, PAIR: 3 } as const;

export type TimetableValidationError =
  (typeof TIMETABLE_VALIDATION_ERROR)[keyof typeof TIMETABLE_VALIDATION_ERROR];

export const TIMETABLE_WEEK_PARITY = {
  NUMERATOR: 'NUMERATOR',
  DENOMINATOR: 'DENOMINATOR',
} as const;

export type TimetableWeekParity =
  (typeof TIMETABLE_WEEK_PARITY)[keyof typeof TIMETABLE_WEEK_PARITY];

export const TIMETABLE_PHASE_ORDER = {
  WEEKLY_FIRST: 'WEEKLY_FIRST',
  ALTERNATING_FIRST: 'ALTERNATING_FIRST',
} as const;

export type TimetablePhaseOrder =
  (typeof TIMETABLE_PHASE_ORDER)[keyof typeof TIMETABLE_PHASE_ORDER];

export const TIMETABLE_SKIP_REASON = {
  EXCLUDED_DATE: 'EXCLUDED_DATE',
} as const;

export type TimetableSkipReason =
  (typeof TIMETABLE_SKIP_REASON)[keyof typeof TIMETABLE_SKIP_REASON];

export const TIMETABLE_CONFLICT_CODE = {
  INVALID_EVENT_SLOT: 'INVALID_EVENT_SLOT',
  SUNDAY_CLASS_FORBIDDEN: 'SUNDAY_CLASS_FORBIDDEN',
  TEACHER_OVERLAP: 'TEACHER_OVERLAP',
  STUDENT_OVERLAP: 'STUDENT_OVERLAP',
  CONFIRMED_UNAVAILABILITY: 'CONFIRMED_UNAVAILABILITY',
  UNAUTHORIZED_LATE_SLOT: 'UNAUTHORIZED_LATE_SLOT',
  SATURDAY_RESTRICTION_VIOLATION: 'SATURDAY_RESTRICTION_VIOLATION',
  EXAM_INTERVAL_VIOLATION: 'EXAM_INTERVAL_VIOLATION',
  EXAM_TEACHER_OVERLAP: 'EXAM_TEACHER_OVERLAP',
  EXAM_STUDENT_OVERLAP: 'EXAM_STUDENT_OVERLAP',
  MISSING_PARTICIPANTS: 'MISSING_PARTICIPANTS',
  RESERVED_SLOT_OCCUPIED: 'RESERVED_SLOT_OCCUPIED',
  SATURDAY_CAPACITY_EXCEEDED: 'SATURDAY_CAPACITY_EXCEEDED',
} as const;

export type TimetableConflictCode =
  (typeof TIMETABLE_CONFLICT_CODE)[keyof typeof TIMETABLE_CONFLICT_CODE];

export const TIMETABLE_SOFT_PENALTY_CODE = {
  EXCESSIVE_DAILY_LOAD: 'EXCESSIVE_DAILY_LOAD',
  PRACTICE_BEFORE_LECTURE: 'PRACTICE_BEFORE_LECTURE',
  SCHEDULE_WINDOW: 'SCHEDULE_WINDOW',
  LATE_SATURDAY_SLOT: 'LATE_SATURDAY_SLOT',
} as const;

export type TimetableSoftPenaltyCode =
  (typeof TIMETABLE_SOFT_PENALTY_CODE)[keyof typeof TIMETABLE_SOFT_PENALTY_CODE];

// Score per violating unit: a pair above the daily limit, a free pair inside a day, one event.
export const TIMETABLE_SOFT_WEIGHT = {
  [TIMETABLE_SOFT_PENALTY_CODE.EXCESSIVE_DAILY_LOAD]: 10,
  [TIMETABLE_SOFT_PENALTY_CODE.PRACTICE_BEFORE_LECTURE]: 20,
  [TIMETABLE_SOFT_PENALTY_CODE.SCHEDULE_WINDOW]: 5,
  [TIMETABLE_SOFT_PENALTY_CODE.LATE_SATURDAY_SLOT]: 3,
} as const;

export const MAX_PREFERRED_DAILY_PAIRS = 4 as const;

export const MIN_EXAM_FREE_DAYS = 1 as const;

const PAIR_NUMBERS = Object.keys(PAIR_SCHEDULE).map(Number);

export const FIRST_PAIR: PairNumber = Math.min(...PAIR_NUMBERS) as PairNumber;

export const LAST_PAIR: PairNumber = Math.max(...PAIR_NUMBERS) as PairNumber;

export const FIRST_LATE_PAIR = 6 as const;

// Saturday-only classes are preferred up to this pair; later ones are penalized.
export const LAST_PREFERRED_SATURDAY_PAIR = 3 as const;

// A short semester may add any number of Saturdays, but one group or teacher gets at most this
// many pairs on a single Saturday.
export const MAX_PAIRS_PER_SATURDAY = 5 as const;

// Two typical weekdays fit onto one makeup Saturday before guided Saturday rotation is required.
export const SOURCE_DAYS_PER_SATURDAY = 2 as const;

export const OCCUPANCY_KIND = {
  TEACHER: 'teacher',
  SUBGROUP: 'subgroup',
  GROUP: 'group',
  STUDENT: 'student',
  STREAM: 'stream',
} as const;

export type OccupancyKind = (typeof OCCUPANCY_KIND)[keyof typeof OCCUPANCY_KIND];

export const TIMETABLE_ASSIGNMENT_TEACHING_TYPE = {
  LECTURE: 'LECTURE',
  PRACTICAL: 'PRACTICAL',
  SEMINAR: 'SEMINAR',
  LABORATORY: 'LABORATORY',
} as const;

export type TimetableAssignmentTeachingType =
  (typeof TIMETABLE_ASSIGNMENT_TEACHING_TYPE)[keyof typeof TIMETABLE_ASSIGNMENT_TEACHING_TYPE];

export const TIMETABLE_TEACHING_TYPE = {
  ...TIMETABLE_ASSIGNMENT_TEACHING_TYPE,
  EXAM: 'EXAM',
} as const;

export type TimetableTeachingType =
  (typeof TIMETABLE_TEACHING_TYPE)[keyof typeof TIMETABLE_TEACHING_TYPE];

export const ACADEMIC_YEAR_PATTERN = /^\d{4}\/\d{4}$/;

export const MAX_TEACHING_WEEKS = 52 as const;
export const MAX_ACADEMIC_HOURS = 400 as const;
export const MAX_DISCIPLINE_TITLE_LENGTH = 200 as const;
export const MAX_MEETING_URL_LENGTH = 2048 as const;
export const MAX_SOLVER_CANDIDATES = 5 as const;
export const MAX_SOLVER_TIMEOUT_MS = 10_000 as const;

export const DEFAULT_MAX_CANDIDATES = 1 as const;
export const DEFAULT_TIMEOUT_MS = 5000 as const;

// A short-semester attempt with a given Saturday count gets at most this share of the remaining time.
export const SATURDAY_ATTEMPT_TIME_SHARE = 4 as const;

// Weekday slot heuristic tiers:
// - pairs 1..MAX_STANDARD_PAIR: cost equals the pair number
// - pair MID_STANDARD_PAIR (5): flat cost MID_PAIR_COST
// - late pairs >= FIRST_LATE_PAIR (6..7): LATE_PAIR_PENALTY + pair
export const MAX_STANDARD_PAIR = 4 as const;
export const MID_STANDARD_PAIR = 5 as const;
export const MID_PAIR_COST = 10 as const;
export const LATE_PAIR_PENALTY = 30 as const;
export const SATURDAY_LATE_PENALTY_MULTIPLIER = 50 as const;

export const SLOT_PREFERENCE = {
  PREFERRED: 'PREFERRED',
  UNDESIRABLE: 'UNDESIRABLE',
} as const;

export type SlotPreference = (typeof SLOT_PREFERENCE)[keyof typeof SLOT_PREFERENCE];

// Teachers rate Monday to Friday only; Saturday classes are compensation days and ignore wishes.
export const SLOT_PREFERENCE_DAYS_PER_WEEK = 5 as const;
export const MAX_SLOT_PREFERENCES = SLOT_PREFERENCE_DAYS_PER_WEEK * LAST_PAIR;
export const PREFERRED_SLOT_HEURISTIC_BONUS = -100 as const;
export const UNDESIRABLE_SLOT_HEURISTIC_PENALTY = 1000 as const;

export const PREFERENCE_HEURISTIC_COST: Readonly<Record<SlotPreference, number>> = {
  [SLOT_PREFERENCE.PREFERRED]: PREFERRED_SLOT_HEURISTIC_BONUS,
  [SLOT_PREFERENCE.UNDESIRABLE]: UNDESIRABLE_SLOT_HEURISTIC_PENALTY,
} as const;

const [FIRST_PAIR_START_HOURS, FIRST_PAIR_START_MINUTES] = PAIR_SCHEDULE[1].start
  .split(':')
  .map(Number);
const [FIRST_PAIR_END_HOURS, FIRST_PAIR_END_MINUTES] = PAIR_SCHEDULE[1].end.split(':').map(Number);

export const DEFAULT_ICS_FOLD_LIMIT = 75 as const;
/** RFC 5545 INTEGER is a signed 32-bit value. */
export const ICS_MAX_INTEGER = 2_147_483_647 as const;
export const DEFAULT_PAIR_DURATION_MINUTES =
  FIRST_PAIR_END_HOURS * 60 +
  FIRST_PAIR_END_MINUTES -
  (FIRST_PAIR_START_HOURS * 60 + FIRST_PAIR_START_MINUTES);
export const ICS_PRODID = '-//Karazin UniVerse//Timetable//UK' as const;
export const ICS_UID_DOMAIN = 'timetable.universe.karazin.ua' as const;
export const ICS_DEFAULT_CALENDAR_NAME = 'UniVerse Timetable' as const;

// The ICS feed is intentionally Ukrainian-only (matching ICS_PRODID ending in UK).
export const TEACHING_TYPE_LABELS: Readonly<
  Record<TimetableTeachingType | ScheduleEventType, string>
> = {
  LECTURE: 'Лекція',
  PRACTICAL: 'Практика',
  LABORATORY: 'Лабораторна',
  SEMINAR: 'Семінар',
  EXAM: 'Іспит',
  lecture: 'Лекція',
  practice: 'Практика',
  lab: 'Лабораторна',
  seminar: 'Семінар',
  consultation: 'Консультація',
  exam: 'Іспит',
};

export const ICS_FIELD_LABELS = {
  TEACHER: 'Викладач',
  GROUP: 'Група',
  GROUPS: 'Групи',
  LINK: 'Посилання',
} as const;

export const EUROPE_KYIV_VTIMEZONE: readonly string[] = [
  'BEGIN:VTIMEZONE',
  `TZID:${TIMETABLE_TIME_ZONE}`,
  'BEGIN:DAYLIGHT',
  'TZNAME:EEST',
  'TZOFFSETFROM:+0200',
  'TZOFFSETTO:+0300',
  'DTSTART:19700329T030000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
  'END:DAYLIGHT',
  'BEGIN:STANDARD',
  'TZNAME:EET',
  'TZOFFSETFROM:+0300',
  'TZOFFSETTO:+0200',
  'DTSTART:19701025T040000',
  'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
  'END:STANDARD',
  'END:VTIMEZONE',
];

export const SATURDAY_ROTATION_TEACHING_WEEKS: readonly number[] = [14, 15];
