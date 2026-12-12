import { MS_PER_DAY, SUNDAY } from '../../constants/date.ts';
import {
  ELECTIVE_RESERVED_SLOT,
  EXAM_PAIR_COUNT,
  FIRST_PAIR,
  LAST_PAIR,
  LAST_PREFERRED_SATURDAY_PAIR,
  MAX_PAIRS_PER_SATURDAY,
  MAX_PREFERRED_DAILY_PAIRS,
  MIN_EXAM_FREE_DAYS,
  OCCUPANCY_KIND,
  TIMETABLE_CONFLICT_CODE,
  TIMETABLE_SOFT_PENALTY_CODE,
  TIMETABLE_SOFT_WEIGHT,
  TIMETABLE_TEACHING_TYPE,
  TIMETABLE_WEEKDAY,
} from '../../constants/timetable.ts';
import type { OccupancyKind } from '../../constants/timetable.ts';
import type {
  CheckTimetableConflictsParams,
  ConflictReport,
  HardConflict,
  ParticipantEntity,
  ScheduledEvent,
  SoftPenalty,
  TeacherUnavailability,
  TeachingDemand,
} from '../../types/timetable.ts';
import type { DayOccupancy, EventSlot } from '../../types/timetable-solver.ts';
import { getEventSpan, getLastAllowedPair, parseIsoDate } from './calendar.ts';
import { isReservedSlot } from './study-semester.ts';

export function toEventSlot(event: ScheduledEvent): EventSlot | null {
  const dateMs = parseIsoDate(event.date);
  const span = getEventSpan(event);
  const lastPair = event.pair + span - 1;
  const isExam = event.teachingType === TIMETABLE_TEACHING_TYPE.EXAM;

  if (
    dateMs === null ||
    !Number.isInteger(event.pair) ||
    !Number.isInteger(span) ||
    event.pair < FIRST_PAIR ||
    span < 1 ||
    lastPair > LAST_PAIR ||
    (isExam && span !== EXAM_PAIR_COUNT)
  ) {
    return null;
  }

  return { event, dateMs, firstPair: event.pair, lastPair };
}

export function toEventSlots(events: ScheduledEvent[]): EventSlot[] {
  const slots: EventSlot[] = [];

  for (const event of events) {
    const slot = toEventSlot(event);

    if (slot !== null) {
      slots.push(slot);
    }
  }

  return slots;
}

function isSlotOverlap(first: EventSlot, second: EventSlot): boolean {
  return (
    first.dateMs === second.dateMs &&
    first.firstPair <= second.lastPair &&
    second.firstPair <= first.lastPair
  );
}

/**
 * Explicit non-empty student sets win when both entities carry them. Otherwise students intersect
 * through a shared subgroup, shared stream, or a shared group; two different subgroups of one
 * group never intersect.
 */
export function hasStudentIntersection(
  first: ParticipantEntity,
  second: ParticipantEntity,
): boolean {
  if (
    first.studentIds &&
    first.studentIds.length > 0 &&
    second.studentIds &&
    second.studentIds.length > 0
  ) {
    const firstStudents = new Set(first.studentIds);

    return second.studentIds.some((studentId): boolean => firstStudents.has(studentId));
  }

  if (first.subgroupId !== undefined && second.subgroupId !== undefined) {
    return first.subgroupId === second.subgroupId;
  }

  const hasSharedGroup = first.groupIds.some((groupId): boolean =>
    second.groupIds.includes(groupId),
  );

  if (!hasSharedGroup) {
    return first.streamId !== undefined && first.streamId === second.streamId;
  }

  return true;
}

function getDuplicateIdConflicts(events: ScheduledEvent[]): HardConflict[] {
  const seenIds = new Set<string>();
  const conflicts: HardConflict[] = [];

  for (const event of events) {
    if (seenIds.has(event.id)) {
      conflicts.push({
        code: TIMETABLE_CONFLICT_CODE.INVALID_EVENT_SLOT,
        message: `Duplicate event id ${event.id}`,
        eventIds: [event.id],
        details: { duplicateEventId: event.id },
      });
    } else {
      seenIds.add(event.id);
    }
  }

  return conflicts;
}

function getPairwiseOverlapConflicts(first: EventSlot, second: EventSlot): HardConflict[] {
  const conflicts: HardConflict[] = [];
  const eventIds = [first.event.id, second.event.id];
  const isExam =
    first.event.teachingType === TIMETABLE_TEACHING_TYPE.EXAM ||
    second.event.teachingType === TIMETABLE_TEACHING_TYPE.EXAM;
  const details = { date: first.event.date, pair: Math.max(first.firstPair, second.firstPair) };

  if (first.event.teacherId !== undefined && first.event.teacherId === second.event.teacherId) {
    conflicts.push({
      code: isExam
        ? TIMETABLE_CONFLICT_CODE.EXAM_TEACHER_OVERLAP
        : TIMETABLE_CONFLICT_CODE.TEACHER_OVERLAP,
      message: `Teacher ${first.event.teacherId} is double booked`,
      eventIds,
      details: { ...details, teacherId: first.event.teacherId },
    });
  }

  if (hasStudentIntersection(first.event, second.event)) {
    conflicts.push({
      code: isExam
        ? TIMETABLE_CONFLICT_CODE.EXAM_STUDENT_OVERLAP
        : TIMETABLE_CONFLICT_CODE.STUDENT_OVERLAP,
      message: 'Events share students at the same time',
      eventIds,
      details,
    });
  }

  return conflicts;
}

function getOverlapConflicts(slots: EventSlot[]): HardConflict[] {
  const slotsByDate = new Map<number, EventSlot[]>();

  for (const slot of slots) {
    const daySlots = slotsByDate.get(slot.dateMs);

    if (daySlots) {
      daySlots.push(slot);
    } else {
      slotsByDate.set(slot.dateMs, [slot]);
    }
  }

  const conflicts: HardConflict[] = [];

  for (const daySlots of slotsByDate.values()) {
    for (let firstIndex = 0; firstIndex < daySlots.length; firstIndex += 1) {
      const first = daySlots[firstIndex];

      for (let secondIndex = firstIndex + 1; secondIndex < daySlots.length; secondIndex += 1) {
        const second = daySlots[secondIndex];

        if (isSlotOverlap(first, second)) {
          conflicts.push(...getPairwiseOverlapConflicts(first, second));
        }
      }
    }
  }

  return conflicts;
}

function getUnavailabilityConflicts(
  slots: EventSlot[],
  unavailability: TeacherUnavailability[],
): HardConflict[] {
  const confirmed = unavailability.filter(({ isConfirmed }): boolean => isConfirmed);

  return slots.flatMap(({ event, firstPair, lastPair }): HardConflict[] =>
    confirmed
      .filter(
        (entry): boolean =>
          entry.teacherId === event.teacherId &&
          entry.date === event.date &&
          entry.pair >= firstPair &&
          entry.pair <= lastPair,
      )
      .map((entry): HardConflict => ({
        code: TIMETABLE_CONFLICT_CODE.CONFIRMED_UNAVAILABILITY,
        message: `Teacher ${event.teacherId} is unavailable on ${entry.date} pair ${entry.pair}`,
        eventIds: [event.id],
        details: { date: entry.date, pair: entry.pair, teacherId: event.teacherId },
      })),
  );
}

function getSaturdayViolationMessage(
  isExamOnSaturday: boolean,
  isSaturdayOnlyOnWeekday: boolean,
): string {
  if (isExamOnSaturday) {
    return 'Exam cannot be scheduled on Saturday';
  }

  if (isSaturdayOnlyOnWeekday) {
    return 'Saturday-only discipline scheduled on a weekday';
  }

  return 'Weekday discipline scheduled on a non-makeup Saturday';
}

function getEventCalendarConflicts(slot: EventSlot): HardConflict[] {
  const { event, dateMs, lastPair } = slot;
  const conflicts: HardConflict[] = [];
  const isExam = event.teachingType === TIMETABLE_TEACHING_TYPE.EXAM;
  const dayOfWeek = new Date(dateMs).getUTCDay();
  const isSaturday = dayOfWeek === TIMETABLE_WEEKDAY.SATURDAY;

  if (dayOfWeek === SUNDAY) {
    conflicts.push({
      code: TIMETABLE_CONFLICT_CODE.SUNDAY_CLASS_FORBIDDEN,
      message: `Sunday class is forbidden: ${event.date}`,
      eventIds: [event.id],
      details: { date: event.date },
    });
  }

  if (lastPair > getLastAllowedPair(event.hasLateSlotAuthorization)) {
    conflicts.push({
      code: TIMETABLE_CONFLICT_CODE.UNAUTHORIZED_LATE_SLOT,
      message: `Pair ${lastPair} requires dean authorization`,
      eventIds: [event.id],
      details: { date: event.date, pair: lastPair },
    });
  }

  if (
    isReservedSlot({
      studySemester: event.studySemester,
      weekday: dayOfWeek,
      firstPair: event.pair,
      lastPair,
    })
  ) {
    conflicts.push({
      code: TIMETABLE_CONFLICT_CODE.RESERVED_SLOT_OCCUPIED,
      message: `Pair ${ELECTIVE_RESERVED_SLOT.PAIR} on Wednesday is reserved for electives in this semester`,
      eventIds: [event.id],
      details: { date: event.date, pair: event.pair },
    });
  }

  const isSaturdayOnlyOnWeekday = event.isSaturdayOnly === true && !isSaturday;
  const isWeekdayOnlyOnSaturday =
    isSaturday && !isExam && event.isSaturdayOnly !== true && event.isMakeupSaturday !== true;
  const isExamOnSaturday = isSaturday && isExam;

  if (isSaturdayOnlyOnWeekday || isWeekdayOnlyOnSaturday || isExamOnSaturday) {
    conflicts.push({
      code: TIMETABLE_CONFLICT_CODE.SATURDAY_RESTRICTION_VIOLATION,
      message: getSaturdayViolationMessage(isExamOnSaturday, isSaturdayOnlyOnWeekday),
      eventIds: [event.id],
      details: { date: event.date },
    });
  }

  return conflicts;
}

function getCalendarRestrictionConflicts(slots: EventSlot[]): HardConflict[] {
  return slots.flatMap(getEventCalendarConflicts);
}

function collectSubgroupsByGroup(slots: EventSlot[]): Map<string, Set<string>> {
  const subgroupsByGroup = new Map<string, Set<string>>();

  for (const { event } of slots) {
    if (event.subgroupId === undefined) {
      continue;
    }

    for (const groupId of event.groupIds) {
      const existing = subgroupsByGroup.get(groupId);

      if (existing) {
        existing.add(event.subgroupId);
      } else {
        subgroupsByGroup.set(groupId, new Set([event.subgroupId]));
      }
    }
  }

  return subgroupsByGroup;
}

function getExamBuckets(
  event: ScheduledEvent,
  subgroupsByGroup: Map<string, Set<string>>,
): Array<{ key: string; label: string }> {
  const buckets: Array<{ key: string; label: string }> = [];

  if (event.studentIds && event.studentIds.length > 0) {
    for (const studentId of event.studentIds) {
      buckets.push({ key: `student:${studentId}`, label: studentId });
    }
  }

  if (event.subgroupId !== undefined) {
    buckets.push({ key: `subgroup:${event.subgroupId}`, label: event.subgroupId });
  } else {
    for (const groupId of event.groupIds) {
      const subgroups = subgroupsByGroup.get(groupId);

      if (subgroups) {
        for (const subgroupId of subgroups) {
          buckets.push({ key: `subgroup:${subgroupId}`, label: subgroupId });
        }
      } else {
        buckets.push({ key: `group:${groupId}`, label: groupId });
      }
    }
  }

  if (event.streamId !== undefined) {
    buckets.push({ key: `stream:${event.streamId}`, label: event.streamId });
  }

  return buckets;
}

/** Consecutive exams of one group or subgroup need MIN_EXAM_FREE_DAYS full exam-free calendar days. */
function getExamIntervalConflicts(slots: EventSlot[]): HardConflict[] {
  const examSlots = slots.filter(
    (slot): boolean => slot.event.teachingType === TIMETABLE_TEACHING_TYPE.EXAM,
  );
  const subgroupsByGroup = collectSubgroupsByGroup(examSlots);
  const examsByBucket = new Map<string, { label: string; exams: EventSlot[] }>();

  for (const slot of examSlots) {
    for (const { key, label } of getExamBuckets(slot.event, subgroupsByGroup)) {
      const bucket = examsByBucket.get(key) ?? { label, exams: [] };

      bucket.exams.push(slot);
      examsByBucket.set(key, bucket);
    }
  }

  const conflicts: HardConflict[] = [];
  const reportedPairs = new Set<string>();

  for (const [key, { label, exams }] of examsByBucket.entries()) {
    const sorted = [...exams].sort((first, second): number => first.dateMs - second.dateMs);

    // Student intersection is not transitive, so every close pair in the bucket is compared.
    for (let previousIndex = 0; previousIndex < sorted.length - 1; previousIndex += 1) {
      const previous = sorted[previousIndex];

      for (let nextIndex = previousIndex + 1; nextIndex < sorted.length; nextIndex += 1) {
        const next = sorted[nextIndex];
        const freeDays = (next.dateMs - previous.dateMs) / MS_PER_DAY - 1;

        if (freeDays >= MIN_EXAM_FREE_DAYS) {
          break;
        }

        if (!hasStudentIntersection(previous.event, next.event)) {
          continue;
        }

        const pairKey =
          previous.event.id < next.event.id
            ? `${previous.event.id}\0${next.event.id}`
            : `${next.event.id}\0${previous.event.id}`;

        if (!reportedPairs.has(pairKey)) {
          reportedPairs.add(pairKey);
          conflicts.push({
            code: TIMETABLE_CONFLICT_CODE.EXAM_INTERVAL_VIOLATION,
            message: `Participant ${label} needs ${MIN_EXAM_FREE_DAYS} exam-free day(s) between exams`,
            eventIds: [previous.event.id, next.event.id],
            details: { participant: key, freeDays },
          });
        }
      }
    }
  }

  return conflicts;
}

function getOccupancyEntries(
  event: ScheduledEvent,
  subgroupsByGroup: Map<string, Set<string>>,
  includeParticipantIds: boolean,
): Array<{ kind: OccupancyKind; id: string }> {
  const entries: Array<{ kind: OccupancyKind; id: string }> = [];

  if (event.teacherId !== undefined) {
    entries.push({ kind: OCCUPANCY_KIND.TEACHER, id: event.teacherId });
  }

  if (event.subgroupId !== undefined) {
    entries.push({ kind: OCCUPANCY_KIND.SUBGROUP, id: event.subgroupId });
  } else {
    for (const groupId of event.groupIds) {
      const subgroups = subgroupsByGroup.get(groupId);

      if (subgroups) {
        for (const subgroupId of subgroups) {
          entries.push({ kind: OCCUPANCY_KIND.SUBGROUP, id: subgroupId });
        }
      } else {
        entries.push({ kind: OCCUPANCY_KIND.GROUP, id: groupId });
      }
    }
  }

  if (includeParticipantIds) {
    for (const studentId of event.studentIds ?? []) {
      entries.push({ kind: OCCUPANCY_KIND.STUDENT, id: studentId });
    }

    if (event.streamId !== undefined) {
      entries.push({ kind: OCCUPANCY_KIND.STREAM, id: event.streamId });
    }
  }

  return entries;
}

export function getDayOccupancies(
  slots: EventSlot[],
  includeParticipantIds = false,
): DayOccupancy[] {
  const subgroupsByGroup = collectSubgroupsByGroup(slots);
  const occupancies = new Map<string, DayOccupancy>();

  for (const { event, firstPair, lastPair } of slots) {
    for (const { kind, id } of getOccupancyEntries(
      event,
      subgroupsByGroup,
      includeParticipantIds,
    )) {
      const key = `${kind}:${id}|${event.date}`;
      const occupancy = occupancies.get(key) ?? {
        kind,
        id,
        date: event.date,
        pairs: new Set<number>(),
        eventIds: new Set<string>(),
      };

      for (let pair = firstPair; pair <= lastPair; pair += 1) {
        occupancy.pairs.add(pair);
      }

      occupancy.eventIds.add(event.id);
      occupancies.set(key, occupancy);
    }
  }

  return [...occupancies.values()];
}

function getSaturdayCapacityConflicts(
  slots: EventSlot[],
  fixedEventIds?: ReadonlySet<string>,
): HardConflict[] {
  const saturdaySlots = slots.filter(
    ({ dateMs }): boolean => new Date(dateMs).getUTCDay() === TIMETABLE_WEEKDAY.SATURDAY,
  );

  if (saturdaySlots.length === 0) {
    return [];
  }

  const conflicts: HardConflict[] = [];

  for (const { kind, id, date, pairs, eventIds } of getDayOccupancies(saturdaySlots, true)) {
    const label = `${kind} ${id}`;
    const hasNonFixed =
      !fixedEventIds || [...eventIds].some((eventId): boolean => !fixedEventIds.has(eventId));

    if (pairs.size > MAX_PAIRS_PER_SATURDAY && hasNonFixed) {
      conflicts.push({
        code: TIMETABLE_CONFLICT_CODE.SATURDAY_CAPACITY_EXCEEDED,
        message: `${label} exceeds the maximum of ${MAX_PAIRS_PER_SATURDAY} pairs on Saturday ${date} (${pairs.size} pairs)`,
        eventIds: [...eventIds],
        details: { date, label, pairCount: pairs.size, maxPairs: MAX_PAIRS_PER_SATURDAY },
      });
    }
  }

  return conflicts;
}

export function hasSaturdayCapacityConflict(
  events: ScheduledEvent[],
  fixedIds: ReadonlySet<string>,
): boolean {
  return getSaturdayCapacityConflicts(toEventSlots(events), fixedIds).length > 0;
}

function getLoadAndWindowPenalties(slots: EventSlot[]): SoftPenalty[] {
  const penalties: SoftPenalty[] = [];

  for (const { kind, id, date, pairs, eventIds } of getDayOccupancies(slots)) {
    const label = `${kind} ${id}`;
    const pairNumbers = [...pairs];
    const excess = pairs.size - MAX_PREFERRED_DAILY_PAIRS;
    const windows = Math.max(...pairNumbers) - Math.min(...pairNumbers) + 1 - pairs.size;

    if (excess > 0) {
      const code = TIMETABLE_SOFT_PENALTY_CODE.EXCESSIVE_DAILY_LOAD;

      penalties.push({
        code,
        score: excess * TIMETABLE_SOFT_WEIGHT[code],
        message: `${label} has ${pairs.size} pairs on ${date}`,
        eventIds: [...eventIds],
      });
    }

    if (windows > 0) {
      const code = TIMETABLE_SOFT_PENALTY_CODE.SCHEDULE_WINDOW;

      penalties.push({
        code,
        score: windows * TIMETABLE_SOFT_WEIGHT[code],
        message: `${label} has ${windows} free pair(s) between classes on ${date}`,
        eventIds: [...eventIds],
      });
    }
  }

  return penalties;
}

function compareSlots(first: EventSlot, second: EventSlot): number {
  return first.dateMs - second.dateMs || first.firstPair - second.firstPair;
}

export function getPrecedencePenalties(
  slots: EventSlot[],
  pendingLectures: TeachingDemand[] = [],
): SoftPenalty[] {
  const pendingKeys = new Set<string>();

  for (const demand of pendingLectures) {
    for (const groupId of demand.groupIds) {
      pendingKeys.add(`${demand.disciplineTitle}\0${groupId}`);
    }
  }

  const earliestLectureByKey = new Map<string, EventSlot>();

  for (const slot of slots) {
    if (slot.event.teachingType !== TIMETABLE_TEACHING_TYPE.LECTURE) {
      continue;
    }

    for (const groupId of slot.event.groupIds) {
      const key = `${slot.event.disciplineTitle}\0${groupId}`;
      const existing = earliestLectureByKey.get(key);

      if (!existing || compareSlots(slot, existing) < 0) {
        earliestLectureByKey.set(key, slot);
      }
    }
  }

  const penalties: SoftPenalty[] = [];

  for (const practice of slots) {
    const { teachingType, disciplineTitle, groupIds } = practice.event;

    if (
      teachingType === TIMETABLE_TEACHING_TYPE.LECTURE ||
      teachingType === TIMETABLE_TEACHING_TYPE.EXAM
    ) {
      continue;
    }

    for (const groupId of groupIds) {
      const key = `${disciplineTitle}\0${groupId}`;

      if (pendingKeys.has(key)) {
        continue;
      }

      const earliest = earliestLectureByKey.get(key);

      if (earliest && compareSlots(practice, earliest) < 0) {
        const code = TIMETABLE_SOFT_PENALTY_CODE.PRACTICE_BEFORE_LECTURE;

        penalties.push({
          code,
          score: TIMETABLE_SOFT_WEIGHT[code],
          message: `${disciplineTitle}: ${teachingType} on ${practice.event.date} precedes the first lecture`,
          eventIds: [practice.event.id, earliest.event.id],
        });
        break;
      }
    }
  }

  return penalties;
}

function getLateSaturdayPenalties(slots: EventSlot[]): SoftPenalty[] {
  return slots
    .filter(
      ({ event, lastPair }): boolean =>
        event.isSaturdayOnly === true && lastPair > LAST_PREFERRED_SATURDAY_PAIR,
    )
    .map(({ event }): SoftPenalty => ({
      code: TIMETABLE_SOFT_PENALTY_CODE.LATE_SATURDAY_SLOT,
      score: TIMETABLE_SOFT_WEIGHT[TIMETABLE_SOFT_PENALTY_CODE.LATE_SATURDAY_SLOT],
      message: `Saturday-only class on ${event.date} should end by pair ${LAST_PREFERRED_SATURDAY_PAIR}`,
      eventIds: [event.id],
    }));
}

/**
 * Pure validation of a timetable before persistence. Hard conflicts make it invalid; soft
 * penalties only lower its quality score. Events with an unusable date or pair range are reported
 * and excluded from the remaining checks.
 */
export function checkTimetableConflicts({
  events,
  fixedEventIds,
  unavailability = [],
}: CheckTimetableConflictsParams): ConflictReport {
  const slots = toEventSlots(events);
  const invalidConflicts: HardConflict[] = events
    .filter((event): boolean => toEventSlot(event) === null)
    .map((event): HardConflict => ({
      code: TIMETABLE_CONFLICT_CODE.INVALID_EVENT_SLOT,
      message: `Event ${event.id} has an invalid date, pair or pair span`,
      eventIds: [event.id],
    }));
  const participantConflicts: HardConflict[] = events
    .filter((event): boolean => {
      const hasNoParticipants =
        event.groupIds.length === 0 &&
        (!event.studentIds || event.studentIds.length === 0) &&
        !event.streamId;
      const hasSubgroupWithoutGroup = event.subgroupId !== undefined && event.groupIds.length === 0;

      return hasNoParticipants || hasSubgroupWithoutGroup;
    })
    .map((event): HardConflict => ({
      code: TIMETABLE_CONFLICT_CODE.MISSING_PARTICIPANTS,
      message: `Event ${event.id} must specify participants and parent group for subgroup`,
      eventIds: [event.id],
    }));
  const nonFixedConflicts = [
    ...invalidConflicts,
    ...participantConflicts,
    ...getOverlapConflicts(slots),
    ...getUnavailabilityConflicts(slots, unavailability),
    ...getCalendarRestrictionConflicts(slots),
    ...getExamIntervalConflicts(slots),
    ...getSaturdayCapacityConflicts(slots, fixedEventIds),
  ].filter(
    (conflict): boolean =>
      !fixedEventIds || conflict.eventIds.some((id): boolean => !fixedEventIds.has(id)),
  );
  const hardConflicts = [...getDuplicateIdConflicts(events), ...nonFixedConflicts];
  const softPenalties = [
    ...getLoadAndWindowPenalties(slots),
    ...getPrecedencePenalties(slots),
    ...getLateSaturdayPenalties(slots),
  ];

  return {
    isValid: hardConflicts.length === 0,
    hardConflicts,
    softPenalties,
    totalPenaltyScore: softPenalties.reduce((total, { score }): number => total + score, 0),
  };
}

export function getPrecedenceConflicts(
  report: ConflictReport,
  affectedIds: ReadonlySet<string>,
): SoftPenalty[] {
  return report.softPenalties.filter(
    (penalty): boolean =>
      penalty.code === TIMETABLE_SOFT_PENALTY_CODE.PRACTICE_BEFORE_LECTURE &&
      penalty.eventIds.some((id): boolean => affectedIds.has(id)),
  );
}
