import {
  ACADEMIC_HOURS_PER_PAIR,
  DEFAULT_MAX_CANDIDATES,
  DEFAULT_NOMINAL_WEEKS,
  DEFAULT_TIMEOUT_MS,
  FIRST_PAIR,
  GENERATE_TIMETABLE_ERROR,
  MAX_PAIRS_PER_SATURDAY,
  OCCUPANCY_KIND,
  PREFERENCE_HEURISTIC_COST,
  SATURDAY_ATTEMPT_TIME_SHARE,
  SATURDAY_ROTATION_TEACHING_WEEKS,
  SLOT_PREFERENCE,
  TIMETABLE_SOFT_PENALTY_CODE,
  TIMETABLE_TEACHING_TYPE,
  TIMETABLE_WEEKDAY,
} from '../../constants/timetable.ts';
import type { GenerateTimetableErrorCode, SlotPreference } from '../../constants/timetable.ts';
import type {
  AutomaticMakeupDay,
  GenerateTimetableDiagnostics,
  GenerateTimetableParams,
  GenerateTimetableResult,
  PreferenceViolation,
  ScheduledEvent,
  SoftPenalty,
  TeacherSlotPreference,
  TeachingDemand,
  TimetableDemandDeficit,
} from '../../types/timetable.ts';
import type {
  ApplyRotationMakeupsParams,
  BuildCandidateSlotsParams,
  CalculateDeficitsParams,
  CandidateSlot,
  CapacityGroup,
  CapacityResource,
  ComputeMissingRotationParams,
  SaturdayCompletionContext,
  SchedulableDemandLayer,
  SolverContext,
  SolverSearchStats,
  TimetableSearchParams,
} from '../../types/timetable-solver.ts';
import {
  createScheduledEvent,
  expandSlotOccurrences,
  formatIsoDate,
  getEventSpan,
  getLastAllowedPair,
  getPairsFromAcademicHours,
  getTeachingWeekdayMs,
  isValidSemesterCalendar,
  moveToMakeupSaturday,
  parseIsoDate,
} from './calendar.ts';
import {
  checkTimetableConflicts,
  getPrecedencePenalties,
  hasSaturdayCapacityConflict,
  hasStudentIntersection,
  toEventSlots,
} from './conflicts.ts';
import {
  buildGuidedMakeupDays,
  completeMissing,
  completeSourceDays,
  computeSlotHeuristicCost,
  getDemandWeeklyCounts,
  hasTimedOut,
} from './saturday-compensation.ts';
import { isReservedSlot } from './study-semester.ts';

function hasTeacherConflict(first: TeachingDemand, second: TeachingDemand): boolean {
  if (first.teacherId === undefined || first.teacherId !== second.teacherId) {
    return false;
  }

  if (
    first.streamId !== undefined &&
    first.streamId === second.streamId &&
    first.id === second.id
  ) {
    return false;
  }

  return true;
}

function slotsShareAnyTime(slotA: CandidateSlot, slotB: CandidateSlot): boolean {
  const [smaller, larger] =
    slotA.timeKeys.size <= slotB.timeKeys.size
      ? [slotA.timeKeys, slotB.timeKeys]
      : [slotB.timeKeys, slotA.timeKeys];

  for (const key of smaller) {
    if (larger.has(key)) {
      return true;
    }
  }

  return false;
}

function isValidDemand(demand: TeachingDemand): boolean {
  if (demand.teachingType === TIMETABLE_TEACHING_TYPE.EXAM) {
    return false;
  }

  const hasNoParticipants =
    demand.groupIds.length === 0 &&
    (!demand.studentIds || demand.studentIds.length === 0) &&
    !demand.streamId;
  const hasSubgroupWithoutGroup = demand.subgroupId !== undefined && demand.groupIds.length === 0;

  if (hasNoParticipants || hasSubgroupWithoutGroup) {
    return false;
  }

  return getPairsFromAcademicHours(demand.academicHours).ok;
}

function validateSolverInput(params: TimetableSearchParams): boolean {
  if (!isValidSemesterCalendar(params.calendar)) {
    return false;
  }

  const maxCandidates = params.options?.maxCandidates;

  if (maxCandidates !== undefined && (!Number.isInteger(maxCandidates) || maxCandidates <= 0)) {
    return false;
  }

  const timeoutMs = params.options?.timeoutMs;

  if (timeoutMs !== undefined && (!Number.isFinite(timeoutMs) || timeoutMs < 0)) {
    return false;
  }

  return params.demands.every(isValidDemand);
}

/** Orders events by date, then pair: a pair number stays far below a day in milliseconds. */
function getEventOrder(event: ScheduledEvent): number {
  return Date.parse(event.date) + event.pair;
}

/**
 * A practice whose first event, whatever slots are chosen, comes before every event of each
 * lecture of its discipline always precedes the lecture, so no timetable exists.
 */
function hasUnavoidableLateLecture(
  demands: TeachingDemand[],
  unitCandidateSlots: CandidateSlot[][],
  fixedEvents: ScheduledEvent[],
): boolean {
  const latestFirstByDemand = new Map<number, number>();
  const earliestFirstByDemand = new Map<number, number>();

  for (const slots of unitCandidateSlots) {
    const firstOrders = slots.map((slot): number => getEventOrder(slot.events[0]));
    const { demandIndex } = slots[0];

    // A demand starts with its earliest layer, so it starts no later than any layer's latest start.
    latestFirstByDemand.set(
      demandIndex,
      Math.min(Math.max(...firstOrders), latestFirstByDemand.get(demandIndex) ?? Infinity),
    );
    earliestFirstByDemand.set(
      demandIndex,
      Math.min(...firstOrders, earliestFirstByDemand.get(demandIndex) ?? Infinity),
    );
  }

  return demands.some((practice, practiceIndex): boolean => {
    const practiceFirst = latestFirstByDemand.get(practiceIndex);

    if (
      practiceFirst === undefined ||
      practice.teachingType === TIMETABLE_TEACHING_TYPE.LECTURE ||
      practice.teachingType === TIMETABLE_TEACHING_TYPE.EXAM
    ) {
      return false;
    }

    return practice.groupIds.some((groupId): boolean => {
      const hasFixedLecture = fixedEvents.some(
        (event): boolean =>
          event.teachingType === TIMETABLE_TEACHING_TYPE.LECTURE &&
          event.disciplineTitle === practice.disciplineTitle &&
          event.groupIds.includes(groupId),
      );

      if (hasFixedLecture) {
        return false;
      }

      const lectureFirsts = demands.flatMap((lecture, lectureIndex): number[] => {
        const first = earliestFirstByDemand.get(lectureIndex);

        return lecture.teachingType === TIMETABLE_TEACHING_TYPE.LECTURE &&
          lecture.disciplineTitle === practice.disciplineTitle &&
          lecture.groupIds.includes(groupId) &&
          first !== undefined
          ? [first]
          : [];
      });

      return lectureFirsts.length > 0 && practiceFirst < Math.min(...lectureFirsts);
    });
  });
}

function buildDemandLayers(
  demands: TeachingDemand[],
  teachingWeeks: number,
): SchedulableDemandLayer[] {
  const units: SchedulableDemandLayer[] = [];
  let unitIndexCounter = 0;

  for (let demandIndex = 0; demandIndex < demands.length; demandIndex += 1) {
    const demand = demands[demandIndex];
    const weeklyCounts = getDemandWeeklyCounts({
      demand,
      teachingWeeks,
    });
    const maxCount = Math.max(...weeklyCounts);

    for (let level = 1; level <= maxCount; level += 1) {
      const fullLayerCounts = weeklyCounts.map((count): number => (count >= level ? 1 : 0));
      const layerRequiredPairs = fullLayerCounts.reduce((sum, count): number => sum + count, 0);
      const truncatedWeeklyCounts =
        fullLayerCounts.length >= teachingWeeks
          ? fullLayerCounts.slice(0, teachingWeeks)
          : [
              ...fullLayerCounts,
              ...Array.from({ length: teachingWeeks - fullLayerCounts.length }, (): number => 0),
            ];

      units.push({
        unitIndex: unitIndexCounter,
        demandIndex,
        demand,
        layerIndex: level - 1,
        weeklyCounts: truncatedWeeklyCounts,
        nominalWeeklyCounts: fullLayerCounts,
        requiredPairs: layerRequiredPairs,
      });
      unitIndexCounter += 1;
    }
  }

  return units;
}

function getTimeKey(date: string, pair: number): string {
  return `${date}|${pair}`;
}

function getPreferenceKey(teacherId: string, weekday: number, pair: number): string {
  return `${teacherId}|${weekday}|${pair}`;
}

export function buildPreferenceMap(
  preferences: TeacherSlotPreference[],
): Map<string, SlotPreference> {
  const preferenceMap = new Map<string, SlotPreference>();

  for (const entry of preferences) {
    if (entry.weekday <= TIMETABLE_WEEKDAY.FRIDAY) {
      preferenceMap.set(
        getPreferenceKey(entry.teacherId, entry.weekday, entry.pair),
        entry.preference,
      );
    }
  }

  return preferenceMap;
}

export function getPreferenceViolations(
  events: ScheduledEvent[],
  preferenceMap: Map<string, SlotPreference>,
): PreferenceViolation[] {
  return events.flatMap((event) => {
    if (event.teacherId === undefined) {
      return [];
    }

    const preference = preferenceMap.get(
      getPreferenceKey(event.teacherId, new Date(event.date).getUTCDay(), event.pair),
    );

    return preference === SLOT_PREFERENCE.UNDESIRABLE
      ? [{ teacherId: event.teacherId, date: event.date, pair: event.pair, eventId: event.id }]
      : [];
  });
}

function buildFixedByTimeKey(fixedEvents: ScheduledEvent[]): Map<string, ScheduledEvent[]> {
  const fixedByTimeKey = new Map<string, ScheduledEvent[]>();

  for (const fixedEvent of fixedEvents) {
    for (let offset = 0; offset < getEventSpan(fixedEvent); offset += 1) {
      const key = getTimeKey(fixedEvent.date, fixedEvent.pair + offset);

      fixedByTimeKey.set(key, [...(fixedByTimeKey.get(key) ?? []), fixedEvent]);
    }
  }

  return fixedByTimeKey;
}

function computeMissingOccurrencesForRotation({
  unit,
  occurrences,
  semesterStartMs,
  weekday,
  pair,
}: ComputeMissingRotationParams): ScheduledEvent[] | null {
  const coveredDates = new Set(
    occurrences.filter((entry): boolean => !entry.isMakeup).map((entry): string => entry.date),
  );
  const missingSources = unit.nominalWeeklyCounts.flatMap((count, weekIndex) => {
    const date = formatIsoDate(getTeachingWeekdayMs(semesterStartMs, weekIndex, weekday));

    return count > 0 && !coveredDates.has(date) ? [{ date, weekIndex }] : [];
  });
  const hasBothParities =
    unit.nominalWeeklyCounts.some((count, idx): boolean => count > 0 && idx % 2 === 0) &&
    unit.nominalWeeklyCounts.some((count, idx): boolean => count > 0 && idx % 2 === 1);

  for (const makeup of occurrences.filter((entry): boolean => Boolean(entry.isMakeup))) {
    const matchIndex = missingSources.findIndex(
      (source): boolean => hasBothParities || source.weekIndex % 2 === makeup.weekIndex % 2,
    );

    if (matchIndex < 0) {
      return null;
    }

    missingSources.splice(matchIndex, 1);
  }

  return missingSources.map((source): ScheduledEvent =>
    createScheduledEvent({
      demand: unit.demand,
      date: source.date,
      pair,
    }),
  );
}

function isFixedSlotOccupied(
  demand: TeachingDemand,
  occurrences: Array<{ date: string; pair: number }>,
  fixedByTimeKey: Map<string, ScheduledEvent[]>,
): boolean {
  return occurrences.some((occurrence): boolean =>
    (fixedByTimeKey.get(getTimeKey(occurrence.date, occurrence.pair)) ?? []).some(
      (fixedEvent): boolean =>
        (demand.teacherId !== undefined && fixedEvent.teacherId === demand.teacherId) ||
        hasStudentIntersection(demand, fixedEvent),
    ),
  );
}

function applyRotationMakeupReplacements({
  missingOccurrences,
  rotationMakeupDays,
  confirmedUnavailability,
  fixedByTimeKey,
}: ApplyRotationMakeupsParams): {
  replacements: ScheduledEvent[];
  materializedSourceDates: Set<string>;
} | null {
  const materializedSourceDates = new Set<string>();
  const replacements: ScheduledEvent[] = [];

  for (const source of missingOccurrences) {
    const mapping = rotationMakeupDays.find((entry): boolean => entry.sourceDate === source.date);

    if (!mapping) {
      return null;
    }

    materializedSourceDates.add(source.date);
    replacements.push(moveToMakeupSaturday(source, mapping.date, source.pair));
  }

  const hasConflict = replacements.some(
    (event): boolean =>
      confirmedUnavailability.some(
        (entry): boolean =>
          entry.teacherId === event.teacherId &&
          entry.date === event.date &&
          entry.pair === event.pair,
      ) ||
      (fixedByTimeKey.get(getTimeKey(event.date, event.pair)) ?? []).some(
        (other): boolean =>
          (event.teacherId !== undefined && event.teacherId === other.teacherId) ||
          hasStudentIntersection(event, other),
      ),
  );

  return hasConflict ? null : { replacements, materializedSourceDates };
}

function getOrderedWeekdays(semesterStartMs: number, isSaturdayOnly?: boolean): number[] {
  if (isSaturdayOnly) {
    return [TIMETABLE_WEEKDAY.SATURDAY];
  }

  return [
    TIMETABLE_WEEKDAY.MONDAY,
    TIMETABLE_WEEKDAY.TUESDAY,
    TIMETABLE_WEEKDAY.WEDNESDAY,
    TIMETABLE_WEEKDAY.THURSDAY,
    TIMETABLE_WEEKDAY.FRIDAY,
  ].sort(
    (first, second): number =>
      getTeachingWeekdayMs(semesterStartMs, 0, first) -
      getTeachingWeekdayMs(semesterStartMs, 0, second),
  );
}

function buildCandidateSlotsForUnit(params: BuildCandidateSlotsParams):
  | {
      ok: true;
      slots: CandidateSlot[];
      nextGlobalIndex: number;
    }
  | { ok: false; error: Extract<GenerateTimetableErrorCode, 'TIMEOUT' | 'INVALID_INPUT'> } {
  const {
    unit,
    semesterStartMs,
    calendar,
    preferenceMap,
    strictPreferences,
    maxAutomaticDates,
    rotatesSourceDays,
    rotationMakeupDays,
    confirmedUnavailability,
    fixedByTimeKey,
    unitMaxOccurrences,
    hasPreferences,
    stats,
  } = params;
  const { demand, weeklyCounts, requiredPairs, layerIndex, unitIndex, demandIndex } = unit;
  const weekdays = getOrderedWeekdays(semesterStartMs, demand.isSaturdayOnly);
  const maxPair = getLastAllowedPair(demand.hasLateSlotAuthorization);
  const slots: CandidateSlot[] = [];
  let nextGlobalIndex = params.nextGlobalIndex;

  for (const weekday of weekdays) {
    for (let pair = FIRST_PAIR; pair <= maxPair; pair += 1) {
      const preference = demand.teacherId
        ? preferenceMap.get(getPreferenceKey(demand.teacherId, weekday, pair))
        : undefined;

      if (strictPreferences && preference === SLOT_PREFERENCE.UNDESIRABLE) {
        continue;
      }

      if (
        isReservedSlot({
          studySemester: demand.studySemester,
          weekday,
          firstPair: pair,
          lastPair: pair,
        })
      ) {
        continue;
      }

      if (hasTimedOut(stats)) {
        return { ok: false, error: GENERATE_TIMETABLE_ERROR.TIMEOUT };
      }

      const expandResult = expandSlotOccurrences({
        weekday,
        pair,
        weeklyCounts,
        calendar,
        isSaturdayOnly: demand.isSaturdayOnly,
      });

      if (!expandResult.ok) {
        return { ok: false, error: GENERATE_TIMETABLE_ERROR.INVALID_INPUT };
      }

      const timeKeys = new Set(
        expandResult.occurrences.map((occurrence): string =>
          getTimeKey(occurrence.date, occurrence.pair),
        ),
      );
      const isUnavailable = confirmedUnavailability.some(
        (entry): boolean =>
          entry.teacherId === demand.teacherId && timeKeys.has(getTimeKey(entry.date, entry.pair)),
      );

      if (isUnavailable || isFixedSlotOccupied(demand, expandResult.occurrences, fixedByTimeKey)) {
        continue;
      }

      const currentMax = unitMaxOccurrences.get(unitIndex) ?? 0;

      if (expandResult.occurrences.length > currentMax) {
        unitMaxOccurrences.set(unitIndex, expandResult.occurrences.length);
      }

      const isIncomplete =
        expandResult.occurrences.length !== requiredPairs &&
        !(
          calendar.teachingWeeks < DEFAULT_NOMINAL_WEEKS &&
          maxAutomaticDates > 0 &&
          expandResult.occurrences.length < requiredPairs
        );

      if (isIncomplete) {
        continue;
      }

      let missingOccurrences: ScheduledEvent[] | undefined;

      if (rotatesSourceDays && !demand.isSaturdayOnly) {
        const computed = computeMissingOccurrencesForRotation({
          unit,
          occurrences: expandResult.occurrences,
          semesterStartMs,
          weekday,
          pair,
        });

        if (computed === null) {
          continue;
        }

        missingOccurrences = computed;
      }

      const events: ScheduledEvent[] = expandResult.occurrences.map((occurrence): ScheduledEvent =>
        createScheduledEvent({
          demand,
          date: occurrence.date,
          pair: occurrence.pair,
          isMakeupSaturday: occurrence.isMakeup,
        }),
      );
      let materializedSourceDates: Set<string> | undefined;

      if (rotationMakeupDays && missingOccurrences && missingOccurrences.length > 0) {
        const applied = applyRotationMakeupReplacements({
          missingOccurrences,
          rotationMakeupDays,
          confirmedUnavailability,
          fixedByTimeKey,
        });

        if (!applied) {
          continue;
        }

        events.push(...applied.replacements);
        events.sort(
          (first, second): number =>
            first.date.localeCompare(second.date) || first.pair - second.pair,
        );

        for (const event of applied.replacements) {
          timeKeys.add(getTimeKey(event.date, event.pair));
        }

        materializedSourceDates = applied.materializedSourceDates;
        // Clear missingOccurrences once rotationMakeupDays materializes them into events.
        missingOccurrences = undefined;
      }

      const preferenceCost = preference ? PREFERENCE_HEURISTIC_COST[preference] : 0;
      const heuristicCost = preferenceCost + computeSlotHeuristicCost({ demand, pair });

      slots.push({
        ...(missingOccurrences && missingOccurrences.length > 0 ? { missingOccurrences } : {}),
        ...(materializedSourceDates ? { materializedSourceDates } : {}),
        globalIndex: nextGlobalIndex,
        demandIndex,
        unitIndex,
        layerIndex,
        weekday,
        pair,
        events,
        timeKeys,
        heuristicCost,
      });
      nextGlobalIndex += 1;
    }
  }

  slots.sort(
    (first, second): number =>
      (hasPreferences ? first.heuristicCost - second.heuristicCost : 0) ||
      (maxAutomaticDates > 0 ? second.events.length - first.events.length : 0) ||
      first.heuristicCost - second.heuristicCost,
  );

  return { ok: true, slots, nextGlobalIndex };
}

function buildCapacityGroups(
  units: SchedulableDemandLayer[],
  unitCandidateSlots: CandidateSlot[][],
  saturdayDates: string[],
): CapacityGroup[] {
  const resourceUnits = new Map<string, { resource: CapacityResource; members: number[] }>();

  for (const unit of units) {
    const resources: CapacityResource[] = [
      ...(unit.demand.teacherId
        ? [{ kind: OCCUPANCY_KIND.TEACHER, id: unit.demand.teacherId }]
        : []),
      ...[...new Set(unit.demand.groupIds)].map((groupId): CapacityResource => ({
        kind: OCCUPANCY_KIND.GROUP,
        id: groupId,
      })),
    ];

    for (const resource of resources) {
      const key = `${resource.kind}:${resource.id}`;
      const members = resourceUnits.get(key)?.members ?? [];
      const fitsClique = members.every((memberIndex): boolean =>
        resource.kind === OCCUPANCY_KIND.TEACHER
          ? hasTeacherConflict(unit.demand, units[memberIndex].demand) ||
            unit.demandIndex === units[memberIndex].demandIndex
          : hasStudentIntersection(unit.demand, units[memberIndex].demand),
      );

      if (fitsClique) {
        members.push(unit.unitIndex);
        resourceUnits.set(key, { resource, members });
      }
    }
  }

  return [...resourceUnits.values()].map(({ resource, members }): CapacityGroup => {
    const pairCapacity = getLastAllowedPair(
      members.some(
        (memberIndex): boolean => units[memberIndex].demand.hasLateSlotAuthorization === true,
      ),
    );
    const effectiveCapacity = Math.min(pairCapacity, MAX_PAIRS_PER_SATURDAY);
    const dateCapacities: number[] = [];

    for (const date of saturdayDates) {
      const mandatory = members.reduce(
        (sum, memberIndex): number =>
          sum +
          Math.min(
            ...unitCandidateSlots[memberIndex].map(
              (slot): number => slot.events.filter((event): boolean => event.date === date).length,
            ),
          ),
        0,
      );

      dateCapacities.push(Math.max(0, effectiveCapacity - mandatory));
    }

    dateCapacities.sort((first, second): number => second - first);

    return { resource, members, dateCapacities, pairCapacity };
  });
}

function buildRequiredLecturesMap(
  units: SchedulableDemandLayer[],
  fixedEvents: ScheduledEvent[],
  rotatesSourceDays: boolean,
): number[][] {
  return units.map(({ demand }): number[] => {
    if (!rotatesSourceDays || demand.teachingType === TIMETABLE_TEACHING_TYPE.LECTURE) {
      return [];
    }

    return demand.groupIds.flatMap((groupId): number[] => {
      const hasFixedLecture = fixedEvents.some(
        (event): boolean =>
          event.teachingType === TIMETABLE_TEACHING_TYPE.LECTURE &&
          event.disciplineTitle === demand.disciplineTitle &&
          event.groupIds.includes(groupId),
      );

      if (hasFixedLecture) {
        return [];
      }

      const lectures = units.filter(
        (unit): boolean =>
          unit.demand.teachingType === TIMETABLE_TEACHING_TYPE.LECTURE &&
          unit.demand.disciplineTitle === demand.disciplineTitle &&
          unit.demand.groupIds.includes(groupId),
      );

      return lectures.length === 1 ? [lectures[0].unitIndex] : [];
    });
  });
}

function violatesPrecedence(
  lecture: CandidateSlot,
  practice: CandidateSlot,
  sourceSaturdayDates: string[],
): boolean {
  const firstLecture = lecture.events[0];
  const firstPractice = practice.events[0];

  if (!firstLecture || !firstPractice) {
    return false;
  }

  const earliestDate =
    (lecture.missingOccurrences?.length ?? 0) > 0 && sourceSaturdayDates[0] < firstLecture.date
      ? sourceSaturdayDates[0]
      : firstLecture.date;

  return (
    firstPractice.date < earliestDate ||
    (firstPractice.date === earliestDate && firstPractice.pair < lecture.pair)
  );
}

function addSlotConflict(
  conflicts: Array<Set<number> | undefined>,
  indexA: number,
  indexB: number,
): void {
  let setA = conflicts[indexA];

  if (!setA) {
    setA = new Set<number>();
    conflicts[indexA] = setA;
  }

  setA.add(indexB);

  let setB = conflicts[indexB];

  if (!setB) {
    setB = new Set<number>();
    conflicts[indexB] = setB;
  }

  setB.add(indexA);
}

function buildSparseConflicts(params: {
  units: SchedulableDemandLayer[];
  unitCandidateSlots: CandidateSlot[][];
  totalSlots: number;
  requiredLectures: number[][];
  sourceSaturdayDates: string[];
  stats: SolverSearchStats;
}): Array<Set<number> | undefined> | null {
  const { units, unitCandidateSlots, totalSlots, requiredLectures, sourceSaturdayDates, stats } =
    params;
  const conflicts: Array<Set<number> | undefined> = Array.from(
    { length: totalSlots },
    (): Set<number> | undefined => undefined,
  );

  for (let firstUnit = 0; firstUnit < units.length; firstUnit += 1) {
    const unitA = units[firstUnit];
    const slotsA = unitCandidateSlots[firstUnit];

    for (let secondUnit = firstUnit + 1; secondUnit < units.length; secondUnit += 1) {
      if (hasTimedOut(stats)) {
        return null;
      }

      const unitB = units[secondUnit];
      const slotsB = unitCandidateSlots[secondUnit];
      const isSameDemand = unitA.demandIndex === unitB.demandIndex;
      const checkTeacher = isSameDemand || hasTeacherConflict(unitA.demand, unitB.demand);
      const checkStudent = isSameDemand || hasStudentIntersection(unitA.demand, unitB.demand);

      if (!checkTeacher && !checkStudent) {
        continue;
      }

      for (const slotA of slotsA) {
        for (const slotB of slotsB) {
          const hasPrecedenceConflict =
            (requiredLectures[secondUnit].includes(firstUnit) &&
              violatesPrecedence(slotA, slotB, sourceSaturdayDates)) ||
            (requiredLectures[firstUnit].includes(secondUnit) &&
              violatesPrecedence(slotB, slotA, sourceSaturdayDates));

          if (slotsShareAnyTime(slotA, slotB) || hasPrecedenceConflict) {
            addSlotConflict(conflicts, slotA.globalIndex, slotB.globalIndex);
          }
        }
      }
    }
  }

  return conflicts;
}

function calculateDeficits({
  demands,
  units,
  unitCandidateSlots,
  unitMaxOccurrences,
}: CalculateDeficitsParams): TimetableDemandDeficit[] {
  const deficits: TimetableDemandDeficit[] = [];

  for (let demandIndex = 0; demandIndex < demands.length; demandIndex += 1) {
    const demand = demands[demandIndex];
    const required = demand.academicHours / ACADEMIC_HOURS_PER_PAIR;
    const demandUnits = units.filter((unit): boolean => unit.demandIndex === demandIndex);
    const scheduled = demandUnits.reduce((sum, unit): number => {
      const candidateSlots = unitCandidateSlots[unit.unitIndex];

      if (candidateSlots && candidateSlots.length > 0) {
        return sum + unit.requiredPairs;
      }

      return sum + (unitMaxOccurrences.get(unit.unitIndex) ?? 0);
    }, 0);

    if (scheduled < required) {
      deficits.push({ demandId: demand.id, required, scheduled });
    }
  }

  return deficits;
}

function exceedsCapacityDeficits(context: SolverContext, deficitsByUnit: number[]): boolean {
  return context.capacityGroups.some(
    ({ members, dateCapacities }): boolean =>
      members.reduce((sum, memberIndex): number => {
        const slot = context.assigned[memberIndex];

        return (
          sum +
          (slot === null
            ? deficitsByUnit[memberIndex]
            : context.units[memberIndex].requiredPairs - slot.events.length)
        );
      }, 0) >
      dateCapacities
        .slice(0, context.maxAutomaticDates)
        .reduce((sum, capacity): number => sum + capacity, 0),
  );
}

function hasPartialPrecedenceViolation(context: SolverContext): boolean {
  const pendingLectures = context.units
    .filter((unit): boolean => {
      const slot = context.assigned[unit.unitIndex];
      const isIncomplete =
        slot === null ||
        (slot.events.length < unit.requiredPairs &&
          !slot.events.some((event): boolean => event.date < context.weekSaturdays[0]));

      return isIncomplete && unit.demand.teachingType === TIMETABLE_TEACHING_TYPE.LECTURE;
    })
    .map((unit): TeachingDemand => unit.demand);
  const partialSlots = context.assigned.flatMap((candidate) =>
    candidate === null ? [] : toEventSlots(candidate.events),
  );
  const allPartialSlots = [...context.fixedSlots, ...partialSlots];

  if (context.getNewPrecedencePenalties(allPartialSlots, pendingLectures).length > 0) {
    return true;
  }

  const unassignedLectures = context.units
    .filter(
      (unit): boolean =>
        context.assigned[unit.unitIndex] === null &&
        unit.demand.teachingType === TIMETABLE_TEACHING_TYPE.LECTURE,
    )
    .map((unit): TeachingDemand => unit.demand);
  const slotsBeforeMakeups = allPartialSlots.filter(
    ({ event }): boolean =>
      event.teachingType === TIMETABLE_TEACHING_TYPE.LECTURE ||
      event.date < context.firstMakeupDate,
  );

  return context.getNewPrecedencePenalties(slotsBeforeMakeups, unassignedLectures).length > 0;
}

function buildSortedMissingDemands(context: SolverContext): TeachingDemand[] {
  const missing = context.units.flatMap((unit): TeachingDemand[] => {
    if (context.rotatesSourceDays && !unit.demand.isSaturdayOnly) {
      return [];
    }

    const count = unit.requiredPairs - (context.assigned[unit.unitIndex]?.events.length ?? 0);

    return Array.from({ length: count }, (): TeachingDemand => unit.demand);
  });
  const teacherMissingCounts = new Map<string, number>();

  for (const demand of missing) {
    if (demand.teacherId !== undefined) {
      teacherMissingCounts.set(
        demand.teacherId,
        (teacherMissingCounts.get(demand.teacherId) ?? 0) + 1,
      );
    }
  }

  missing.sort(
    (first, second): number =>
      Number(second.teachingType === TIMETABLE_TEACHING_TYPE.LECTURE) -
        Number(first.teachingType === TIMETABLE_TEACHING_TYPE.LECTURE) ||
      second.groupIds.length - first.groupIds.length ||
      (second.teacherId ? (teacherMissingCounts.get(second.teacherId) ?? 0) : 0) -
        (first.teacherId ? (teacherMissingCounts.get(first.teacherId) ?? 0) : 0),
  );

  return missing;
}

function getCandidateSignature(events: ScheduledEvent[]): string {
  return events
    .map((event): string => `${event.teachingAssignmentId}:${event.date}:${event.pair}`)
    .sort()
    .join('|');
}

function finalizeCandidate(context: SolverContext): void {
  const events: ScheduledEvent[] = [];

  for (const slot of context.assigned) {
    if (slot !== null) {
      events.push(...slot.events);
    }
  }

  const automaticMakeupDates = new Set<string>();
  const automaticMakeupDays: AutomaticMakeupDay[] =
    context.rotationMakeupDays?.filter((mapping): boolean =>
      context.assigned.some(
        (slot): boolean => slot?.materializedSourceDates?.has(mapping.sourceDate) === true,
      ),
    ) ?? [];

  for (const mapping of automaticMakeupDays) {
    automaticMakeupDates.add(mapping.date);
  }

  const sourceDays = new Map<string, ScheduledEvent[]>();

  if (context.rotatesSourceDays && !context.rotationMakeupDays) {
    for (const slot of context.assigned) {
      for (const event of slot?.missingOccurrences ?? []) {
        sourceDays.set(event.date, [...(sourceDays.get(event.date) ?? []), event]);
      }
    }
  }

  const orderedSourceDays = [...sourceDays.entries()].sort(([first], [second]): number =>
    first.localeCompare(second),
  );
  const completionContext: SaturdayCompletionContext = {
    units: context.units,
    capacityGroups: context.capacityGroups,
    fixedEvents: context.fixedEvents,
    fixedIds: context.fixedIds,
    confirmedUnavailability: context.confirmedUnavailability,
    saturdayDates: context.saturdayDates,
    sourceSaturdayDates: context.sourceSaturdayDates,
    maxAutomaticDates: context.maxAutomaticDates,
    events,
    automaticMakeupDates,
    automaticMakeupDays,
    orderedSourceDays,
    missing: buildSortedMissingDemands(context),
    stats: context.stats,
    getNewPrecedencePenalties: context.getNewPrecedencePenalties,
  };
  const completed = context.rotatesSourceDays
    ? completeSourceDays(completionContext, 0, 0)
    : completeMissing(completionContext, 0);

  if (!completed) {
    return;
  }

  const isWorkloadComplete = context.demands.every((demand): boolean => {
    const count = events.filter(
      (event): boolean => event.teachingAssignmentId === demand.id,
    ).length;

    return count === demand.academicHours / ACADEMIC_HOURS_PER_PAIR;
  });

  if (
    !isWorkloadComplete ||
    (context.rotatesSourceDays &&
      hasSaturdayCapacityConflict([...context.fixedEvents, ...events], context.fixedIds))
  ) {
    return;
  }

  // Swapping the slots of identical layers yields the same schedule; the verdict below depends
  // only on the events, so a repeat is skipped and does not use up maxCandidates.
  const signature = getCandidateSignature(events);

  if (context.candidateSignatures.has(signature)) {
    return;
  }

  context.candidateSignatures.add(signature);

  const report = checkTimetableConflicts({
    events: [...context.fixedEvents, ...events],
    unavailability: context.unavailability,
    fixedEventIds: context.fixedIds,
  });
  const hasPracticeBeforeLecture = report.softPenalties.some(
    ({ code, eventIds }): boolean =>
      code === TIMETABLE_SOFT_PENALTY_CODE.PRACTICE_BEFORE_LECTURE &&
      !context.existingPrecedence.has(eventIds[0]),
  );

  if (!report.isValid || hasPracticeBeforeLecture) {
    return;
  }

  const preferenceViolations = getPreferenceViolations(events, context.preferenceMap);

  context.candidates.push({
    events,
    automaticMakeupDates: [...automaticMakeupDates].sort(),
    ...(context.rotatesSourceDays ? { automaticMakeupDays } : {}),
    penaltyScore: report.totalPenaltyScore,
    ...(context.preferences.length > 0 ? { preferenceViolations } : {}),
  });
}

function selectNextUnit(
  context: SolverContext,
): { unitIndex: number; compatibleSlots: CandidateSlot[] } | null {
  let bestUnitIndex = -1;
  let minCompatibleCount = Number.POSITIVE_INFINITY;
  let bestCompatibleSlots: CandidateSlot[] = [];
  const remainingDeficits = [...context.minimumDeficits];

  for (let unitIndex = 0; unitIndex < context.units.length; unitIndex += 1) {
    if (context.assigned[unitIndex] !== null) {
      continue;
    }

    const compatible = context.unitCandidateSlots[unitIndex].filter((slot): boolean => {
      const slotConflicts = context.conflicts[slot.globalIndex];

      if (!slotConflicts) {
        return true;
      }

      return !context.assigned.some(
        (current): boolean => current !== null && slotConflicts.has(current.globalIndex),
      );
    });

    if (compatible.length === 0) {
      return null;
    }

    remainingDeficits[unitIndex] =
      context.units[unitIndex].requiredPairs -
      Math.max(...compatible.map((slot): number => slot.events.length));

    const isBetterCandidate =
      compatible.length < minCompatibleCount ||
      (compatible.length === minCompatibleCount &&
        context.units[unitIndex].demand.teachingType === TIMETABLE_TEACHING_TYPE.LECTURE &&
        context.units[bestUnitIndex]?.demand.teachingType !== TIMETABLE_TEACHING_TYPE.LECTURE);

    if (isBetterCandidate) {
      minCompatibleCount = compatible.length;
      bestUnitIndex = unitIndex;
      bestCompatibleSlots = compatible;
    }
  }

  if (bestUnitIndex === -1 || exceedsCapacityDeficits(context, remainingDeficits)) {
    return null;
  }

  return { unitIndex: bestUnitIndex, compatibleSlots: bestCompatibleSlots };
}

function searchAssignments(context: SolverContext): void {
  context.stats.statesExplored += 1;

  if (hasTimedOut(context.stats)) {
    return;
  }

  if (exceedsCapacityDeficits(context, context.minimumDeficits)) {
    return;
  }

  if (hasPartialPrecedenceViolation(context)) {
    return;
  }

  if (context.assignedCount === context.units.length) {
    finalizeCandidate(context);

    return;
  }

  const next = selectNextUnit(context);

  if (!next) {
    return;
  }

  for (const slot of next.compatibleSlots) {
    context.assigned[next.unitIndex] = slot;
    context.assignedCount += 1;

    searchAssignments(context);

    context.assigned[next.unitIndex] = null;
    context.assignedCount -= 1;

    if (context.candidates.length >= context.maxCandidates || context.stats.timedOut) {
      return;
    }
  }
}

function searchTimetableCandidates(
  params: TimetableSearchParams,
  strictPreferences = false,
  maxAutomaticDates = 0,
): GenerateTimetableResult {
  const {
    demands,
    calendar,
    options,
    rotationMakeupDays,
    unavailability = [],
    fixedEvents = [],
    preferences = [],
  } = params;
  const stats: SolverSearchStats = {
    statesExplored: 0,
    timedOut: false,
    startTime: Date.now(),
    timeoutMs: options?.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  };
  const getDiagnostics = (deficits?: TimetableDemandDeficit[]): GenerateTimetableDiagnostics => ({
    statesExplored: stats.statesExplored,
    timeMs: Date.now() - stats.startTime,
    ...(deficits && deficits.length > 0 ? { deficits } : {}),
  });

  if (!validateSolverInput(params)) {
    return {
      ok: false,
      error: GENERATE_TIMETABLE_ERROR.INVALID_INPUT,
      diagnostics: getDiagnostics(),
    };
  }

  if (demands.length === 0) {
    stats.statesExplored = 1;

    return {
      ok: true,
      candidates: [{ events: [], penaltyScore: 0 }],
      diagnostics: getDiagnostics(),
    };
  }

  const semesterStartMs = parseIsoDate(calendar.startDate);

  if (semesterStartMs === null) {
    return {
      ok: false,
      error: GENERATE_TIMETABLE_ERROR.INVALID_INPUT,
      diagnostics: getDiagnostics(),
    };
  }

  const maxCandidates = options?.maxCandidates ?? DEFAULT_MAX_CANDIDATES;
  const rotatesSourceDays = SATURDAY_ROTATION_TEACHING_WEEKS.includes(calendar.teachingWeeks);
  const units = buildDemandLayers(demands, calendar.teachingWeeks);

  const confirmedUnavailability = unavailability.filter((entry): boolean => entry.isConfirmed);
  const preferenceMap = buildPreferenceMap(preferences);
  const fixedIds = new Set(fixedEvents.map((event): string => event.id));
  const fixedByTimeKey = buildFixedByTimeKey(fixedEvents);
  const unitCandidateSlots: CandidateSlot[][] = [];
  const unitMaxOccurrences = new Map<number, number>();
  let nextGlobalIndex = 0;
  let hasUnitWithoutSlots = false;

  // Slots are built for every unit, even after one has none, so the deficits cover all demands.
  for (const unit of units) {
    const built = buildCandidateSlotsForUnit({
      unit,
      semesterStartMs,
      calendar,
      preferenceMap,
      strictPreferences,
      maxAutomaticDates,
      rotatesSourceDays,
      rotationMakeupDays,
      confirmedUnavailability,
      fixedByTimeKey,
      unitMaxOccurrences,
      nextGlobalIndex,
      hasPreferences: preferences.length > 0,
      stats,
    });

    if (!built.ok) {
      const error =
        hasUnitWithoutSlots && built.error === GENERATE_TIMETABLE_ERROR.TIMEOUT
          ? GENERATE_TIMETABLE_ERROR.NO_FEASIBLE_SOLUTION
          : built.error;

      return { ok: false, error, diagnostics: getDiagnostics() };
    }

    hasUnitWithoutSlots ||= built.slots.length === 0;
    unitCandidateSlots.push(built.slots);
    nextGlobalIndex = built.nextGlobalIndex;
  }

  if (hasUnitWithoutSlots) {
    return {
      ok: false,
      error: GENERATE_TIMETABLE_ERROR.NO_FEASIBLE_SOLUTION,
      diagnostics: getDiagnostics(
        calculateDeficits({ demands, units, unitCandidateSlots, unitMaxOccurrences }),
      ),
    };
  }

  if (
    calendar.teachingWeeks >= DEFAULT_NOMINAL_WEEKS &&
    hasUnavoidableLateLecture(demands, unitCandidateSlots, fixedEvents)
  ) {
    return {
      ok: false,
      error: GENERATE_TIMETABLE_ERROR.NO_FEASIBLE_SOLUTION,
      diagnostics: getDiagnostics(),
    };
  }

  const minimumDeficits = units.map((unit): number =>
    Math.max(
      0,
      unit.requiredPairs -
        Math.max(...unitCandidateSlots[unit.unitIndex].map((slot): number => slot.events.length)),
    ),
  );
  const weekSaturdays = Array.from({ length: calendar.teachingWeeks }, (_, week): string =>
    formatIsoDate(getTeachingWeekdayMs(semesterStartMs, week, TIMETABLE_WEEKDAY.SATURDAY)),
  );
  const saturdayDates = weekSaturdays.filter(
    (date): boolean => !calendar.excludedDates.includes(date),
  );
  const sourceSaturdayDates = saturdayDates.filter(
    (date): boolean => !calendar.makeupSaturdays.some((entry): boolean => entry.date === date),
  );
  const capacityGroups = buildCapacityGroups(units, unitCandidateSlots, saturdayDates);

  if (
    capacityGroups.some(
      ({ members, dateCapacities }): boolean =>
        members.reduce((sum, memberIndex): number => sum + minimumDeficits[memberIndex], 0) >
        dateCapacities.slice(0, maxAutomaticDates).reduce((sum, cap): number => sum + cap, 0),
    )
  ) {
    return {
      ok: false,
      error: GENERATE_TIMETABLE_ERROR.NO_FEASIBLE_SOLUTION,
      diagnostics: getDiagnostics(),
    };
  }

  const requiredLectures = buildRequiredLecturesMap(units, fixedEvents, rotatesSourceDays);
  const conflicts = buildSparseConflicts({
    units,
    unitCandidateSlots,
    totalSlots: nextGlobalIndex,
    requiredLectures,
    sourceSaturdayDates,
    stats,
  });

  if (conflicts === null) {
    return {
      ok: false,
      error: GENERATE_TIMETABLE_ERROR.TIMEOUT,
      diagnostics: getDiagnostics(),
    };
  }

  const fixedSlots = toEventSlots(fixedEvents);
  const existingPrecedence = new Set(
    getPrecedencePenalties(fixedSlots).map((penalty): string => penalty.eventIds[0]),
  );
  const context: SolverContext = {
    demands,
    units,
    unitCandidateSlots,
    unitMaxOccurrences,
    minimumDeficits,
    capacityGroups,
    conflicts,
    fixedEvents,
    fixedIds,
    fixedSlots,
    confirmedUnavailability,
    unavailability,
    preferences,
    preferenceMap,
    existingPrecedence,
    weekSaturdays,
    saturdayDates,
    sourceSaturdayDates,
    firstMakeupDate: saturdayDates[0] ?? calendar.startDate,
    rotatesSourceDays,
    rotationMakeupDays,
    maxCandidates,
    maxAutomaticDates,
    assigned: Array.from<CandidateSlot | null>({ length: units.length }).fill(null),
    assignedCount: 0,
    candidates: [],
    candidateSignatures: new Set<string>(),
    stats,
    getDiagnostics,
    getNewPrecedencePenalties: (slots, pending = []): SoftPenalty[] =>
      getPrecedencePenalties(slots, pending).filter(
        (penalty): boolean => !existingPrecedence.has(penalty.eventIds[0]),
      ),
  };

  searchAssignments(context);

  if (context.candidates.length > 0) {
    context.candidates.sort(
      (first, second): number =>
        (preferences.length > 0
          ? (first.preferenceViolations?.length ?? 0) - (second.preferenceViolations?.length ?? 0)
          : 0) || first.penaltyScore - second.penaltyScore,
    );

    return {
      ok: true,
      candidates: context.candidates.slice(0, maxCandidates),
      diagnostics: getDiagnostics(),
    };
  }

  if (stats.timedOut) {
    return {
      ok: false,
      error: GENERATE_TIMETABLE_ERROR.TIMEOUT,
      diagnostics: getDiagnostics(),
    };
  }

  return {
    ok: false,
    error: GENERATE_TIMETABLE_ERROR.NO_FEASIBLE_SOLUTION,
    diagnostics: getDiagnostics(
      calculateDeficits({ demands, units, unitCandidateSlots, unitMaxOccurrences }),
    ),
  };
}

function generateWithPreferences(
  params: TimetableSearchParams,
  maxAutomaticDates = 0,
): GenerateTimetableResult {
  if (!params.preferences?.length) {
    return searchTimetableCandidates(params, false, maxAutomaticDates);
  }

  const started = Date.now();
  const timeoutMs = params.options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxCandidates = params.options?.maxCandidates ?? DEFAULT_MAX_CANDIDATES;
  const strict = searchTimetableCandidates(
    { ...params, options: { ...params.options, timeoutMs: timeoutMs / 2 } },
    true,
    maxAutomaticDates,
  );

  if (!strict.ok && strict.error === GENERATE_TIMETABLE_ERROR.INVALID_INPUT) {
    return strict;
  }

  if (strict.ok && strict.candidates.length >= maxCandidates) {
    return strict;
  }

  const relaxed = searchTimetableCandidates(
    {
      ...params,
      options: { ...params.options, timeoutMs: Math.max(0, timeoutMs - (Date.now() - started)) },
    },
    false,
    maxAutomaticDates,
  );
  const candidates = strict.ok ? [...strict.candidates] : [];
  const seen = new Set(
    candidates.map((candidate): string => getCandidateSignature(candidate.events)),
  );

  if (relaxed.ok) {
    for (const candidate of relaxed.candidates) {
      const key = getCandidateSignature(candidate.events);

      if (!seen.has(key)) {
        candidates.push(candidate);
        seen.add(key);
      }
    }
  }

  candidates.sort(
    (first, second): number =>
      (first.preferenceViolations?.length ?? 0) - (second.preferenceViolations?.length ?? 0) ||
      first.penaltyScore - second.penaltyScore,
  );

  const diagnostics = {
    statesExplored: strict.diagnostics.statesExplored + relaxed.diagnostics.statesExplored,
    timeMs: Date.now() - started,
  };

  if (candidates.length > 0) {
    return { ok: true, candidates: candidates.slice(0, maxCandidates), diagnostics };
  }

  return { ...relaxed, diagnostics: { ...relaxed.diagnostics, ...diagnostics } };
}

function generateSaturdayRotation(params: GenerateTimetableParams): GenerateTimetableResult {
  const started = Date.now();
  const timeoutMs = params.options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const rotationMakeupDays = buildGuidedMakeupDays(params);
  let priorStates = 0;

  if (rotationMakeupDays) {
    const guided = generateWithPreferences(
      { ...params, rotationMakeupDays, options: { ...params.options, timeoutMs: timeoutMs / 2 } },
      params.calendar.teachingWeeks,
    );

    priorStates = guided.diagnostics.statesExplored;

    if (guided.ok || guided.error === GENERATE_TIMETABLE_ERROR.INVALID_INPUT) {
      return guided;
    }
  }

  const result = generateWithPreferences(
    {
      ...params,
      options: { ...params.options, timeoutMs: Math.max(0, timeoutMs - (Date.now() - started)) },
    },
    params.calendar.teachingWeeks,
  );

  return {
    ...result,
    diagnostics: {
      ...result.diagnostics,
      statesExplored: priorStates + result.diagnostics.statesExplored,
      timeMs: Date.now() - started,
    },
  };
}

export function generateTimetableCandidates(
  params: GenerateTimetableParams,
): GenerateTimetableResult {
  if (!validateSolverInput(params)) {
    return {
      ok: false,
      error: GENERATE_TIMETABLE_ERROR.INVALID_INPUT,
      diagnostics: { statesExplored: 0, timeMs: 0 },
    };
  }

  if (SATURDAY_ROTATION_TEACHING_WEEKS.includes(params.calendar.teachingWeeks)) {
    return generateSaturdayRotation(params);
  }

  const noMissingOccurrences =
    params.calendar.excludedDates.length === 0 &&
    params.demands.every((demand): boolean => {
      const weeklyCounts = getDemandWeeklyCounts({
        demand,
        teachingWeeks: params.calendar.teachingWeeks,
      });

      return weeklyCounts.length <= params.calendar.teachingWeeks;
    });

  if (params.calendar.teachingWeeks >= DEFAULT_NOMINAL_WEEKS || noMissingOccurrences) {
    return generateWithPreferences(params);
  }

  const started = Date.now();
  const timeoutMs = params.options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const lastAttempt = params.calendar.teachingWeeks;
  let statesExplored = 0;
  let timedOut = false;

  for (let maxAutomaticDates = 0; maxAutomaticDates <= lastAttempt; maxAutomaticDates += 1) {
    const remainingMs = Math.max(0, timeoutMs - (Date.now() - started));
    const attemptMs =
      maxAutomaticDates === lastAttempt ? remainingMs : remainingMs / SATURDAY_ATTEMPT_TIME_SHARE;
    const result = generateWithPreferences(
      { ...params, options: { ...params.options, timeoutMs: attemptMs } },
      maxAutomaticDates,
    );
    const isBudgetExhausted = Date.now() - started >= timeoutMs;

    statesExplored += result.diagnostics.statesExplored;
    timedOut ||=
      !result.ok &&
      (result.error === GENERATE_TIMETABLE_ERROR.TIMEOUT ||
        (isBudgetExhausted &&
          maxAutomaticDates < lastAttempt &&
          result.error !== GENERATE_TIMETABLE_ERROR.INVALID_INPUT));

    const isFinal =
      result.ok ||
      result.error === GENERATE_TIMETABLE_ERROR.INVALID_INPUT ||
      maxAutomaticDates === lastAttempt ||
      isBudgetExhausted;

    if (isFinal) {
      const diagnostics = { ...result.diagnostics, statesExplored, timeMs: Date.now() - started };

      // The last attempt allows the most Saturdays, so its answer stands even after an earlier timeout.
      return !result.ok && timedOut && maxAutomaticDates < lastAttempt
        ? { ok: false, error: GENERATE_TIMETABLE_ERROR.TIMEOUT, diagnostics }
        : { ...result, diagnostics };
    }
  }

  return {
    ok: false,
    error: GENERATE_TIMETABLE_ERROR.NO_FEASIBLE_SOLUTION,
    diagnostics: { statesExplored, timeMs: Date.now() - started },
  };
}
