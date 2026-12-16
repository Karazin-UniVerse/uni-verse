import {
  ACADEMIC_HOURS_PER_PAIR,
  DEFAULT_NOMINAL_WEEKS,
  FIRST_PAIR,
  LATE_PAIR_PENALTY,
  LAST_PREFERRED_SATURDAY_PAIR,
  MAX_PAIRS_PER_SATURDAY,
  MAX_STANDARD_PAIR,
  MID_PAIR_COST,
  MID_STANDARD_PAIR,
  OCCUPANCY_KIND,
  SATURDAY_LATE_PENALTY_MULTIPLIER,
  SOURCE_DAYS_PER_SATURDAY,
  TIMETABLE_TEACHING_TYPE,
  TIMETABLE_WEEKDAY,
} from '../../constants/timetable.ts';
import type { AutomaticMakeupDay, ScheduledEvent } from '../../types/timetable.ts';
import type {
  CapacityResource,
  CollectEligibleSaturdayTargetsParams,
  CollectTypicalSourceLoadParams,
  CountMemberSaturdayPairsParams,
  DemandWeeklyCountsParams,
  MissingPlacementParams,
  SaturdayCompletionContext,
  SlotHeuristicParams,
  SolverSearchStats,
  TimetableSearchParams,
} from '../../types/timetable-solver.ts';
import {
  createScheduledEvent,
  formatIsoDate,
  getEvenWeeklyPairCounts,
  getEventSpan,
  getLastAllowedPair,
  getPairsFromAcademicHours,
  getTeachingWeekdayMs,
  getWeeklyPairCounts,
  moveToMakeupSaturday,
  parseIsoDate,
} from './calendar.ts';
import {
  checkTimetableConflicts,
  hasSaturdayCapacityConflict,
  hasStudentIntersection,
  toEventSlots,
} from './conflicts.ts';

export function hasTimedOut(stats: SolverSearchStats): boolean {
  if (Date.now() - stats.startTime < stats.timeoutMs) {
    return false;
  }

  stats.timedOut = true;

  return true;
}

/**
 * Weekday slot heuristic cost: pairs 1..4 cost their pair number, pair 5 costs flat MID_PAIR_COST,
 * and late pairs 6..7 cost LATE_PAIR_PENALTY + pair.
 */
export function computeSlotHeuristicCost({ demand, pair }: SlotHeuristicParams): number {
  if (demand.isSaturdayOnly) {
    if (pair > LAST_PREFERRED_SATURDAY_PAIR) {
      return (pair - LAST_PREFERRED_SATURDAY_PAIR) * SATURDAY_LATE_PENALTY_MULTIPLIER;
    }

    return pair;
  }

  if (pair <= MAX_STANDARD_PAIR) {
    return pair;
  }

  if (pair === MID_STANDARD_PAIR) {
    return MID_PAIR_COST;
  }

  return LATE_PAIR_PENALTY + pair;
}

export function getDemandWeeklyCounts({
  demand,
  teachingWeeks,
}: DemandWeeklyCountsParams): number[] {
  const pairs = demand.academicHours / ACADEMIC_HOURS_PER_PAIR;
  const native = getWeeklyPairCounts({
    pairs,
    weeks: teachingWeeks,
    parity: demand.parity,
    order: demand.order,
  });

  if (native.ok) {
    return native.counts;
  }

  const nominal = getWeeklyPairCounts({
    pairs,
    weeks: DEFAULT_NOMINAL_WEEKS,
    parity: demand.parity,
    order: demand.order,
  });

  return nominal.ok ? nominal.counts : getEvenWeeklyPairCounts(pairs, teachingWeeks);
}

function collectTypicalSourceLoad({
  demands,
  counts,
  teachingWeeks,
  startMs,
}: CollectTypicalSourceLoadParams): { sourceDates: string[]; typicalDayLoad: number } {
  const sourceDates: string[] = [];
  const sourceLoads = new Map<string, number>();

  for (let week = teachingWeeks; week < DEFAULT_NOMINAL_WEEKS; week += 1) {
    for (let day = TIMETABLE_WEEKDAY.MONDAY; day <= TIMETABLE_WEEKDAY.FRIDAY; day += 1) {
      sourceDates.push(formatIsoDate(getTeachingWeekdayMs(startMs, week, day)));
    }

    demands.forEach((demand, demandIndex): void => {
      if (demand.isSaturdayOnly) {
        return;
      }

      for (const group of demand.groupIds) {
        const key = `${week}:${group}`;

        sourceLoads.set(key, (sourceLoads.get(key) ?? 0) + (counts[demandIndex][week] ?? 0));
      }
    });
  }

  // Sort chronologically so midweek-start semesters keep teaching-week day order.
  sourceDates.sort((first, second): number => first.localeCompare(second));

  const weekdaysCount = TIMETABLE_WEEKDAY.FRIDAY - TIMETABLE_WEEKDAY.MONDAY + 1;
  const typicalDayLoad = Math.ceil(Math.max(0, ...sourceLoads.values()) / weekdaysCount);

  return { sourceDates, typicalDayLoad };
}

function collectEligibleSaturdayTargets({
  demands,
  counts,
  teachingWeeks,
  startMs,
  typicalDayLoad,
}: CollectEligibleSaturdayTargetsParams): string[] {
  const targets: string[] = [];

  for (let week = 0; week < teachingWeeks; week += 1) {
    const loads = new Map<string, number>();

    demands.forEach((demand, demandIndex): void => {
      if (!demand.isSaturdayOnly) {
        return;
      }

      for (const group of demand.groupIds) {
        loads.set(group, (loads.get(group) ?? 0) + (counts[demandIndex][week] ?? 0));
      }
    });

    if (Math.max(0, ...loads.values()) + typicalDayLoad <= MAX_PAIRS_PER_SATURDAY) {
      targets.push(formatIsoDate(getTeachingWeekdayMs(startMs, week, TIMETABLE_WEEKDAY.SATURDAY)));
    }
  }

  return targets;
}

export function buildGuidedMakeupDays(
  params: TimetableSearchParams,
): AutomaticMakeupDay[] | undefined {
  const { demands, calendar } = params;

  if (
    calendar.excludedDates.length > 0 ||
    calendar.makeupSaturdays.length > 0 ||
    demands.some((demand): boolean => !getPairsFromAcademicHours(demand.academicHours).ok)
  ) {
    return undefined;
  }

  const startMs = parseIsoDate(calendar.startDate);

  if (startMs === null) {
    return undefined;
  }

  const counts = demands.map((demand): number[] =>
    getDemandWeeklyCounts({
      demand,
      teachingWeeks: calendar.teachingWeeks,
    }),
  );
  const { sourceDates, typicalDayLoad } = collectTypicalSourceLoad({
    demands,
    counts,
    teachingWeeks: calendar.teachingWeeks,
    startMs,
  });

  if (typicalDayLoad * SOURCE_DAYS_PER_SATURDAY <= MAX_PAIRS_PER_SATURDAY) {
    return undefined;
  }

  const targets = collectEligibleSaturdayTargets({
    demands,
    counts,
    teachingWeeks: calendar.teachingWeeks,
    startMs,
    typicalDayLoad,
  });

  return targets.length >= sourceDates.length
    ? sourceDates.map((sourceDate, index): AutomaticMakeupDay => ({
        date: targets[index],
        sourceDate,
      }))
    : undefined;
}

function isResourceEvent(resource: CapacityResource, event: ScheduledEvent): boolean {
  return resource.kind === OCCUPANCY_KIND.TEACHER
    ? event.teacherId === resource.id
    : event.subgroupId === undefined && event.groupIds.includes(resource.id);
}

function countMemberOccupiedSaturdayPairs({
  resource,
  existingEvents,
  date,
  members,
  units,
  capacity,
}: CountMemberSaturdayPairsParams): number {
  const occupied = new Set<number>();
  const resourcePairs = new Set<number>();

  for (const existing of existingEvents) {
    if (existing.date !== date) {
      continue;
    }

    const matchesAllMembers = members.every((member): boolean => {
      const demand = units[member].demand;

      return (
        (demand.teacherId !== undefined && demand.teacherId === existing.teacherId) ||
        hasStudentIntersection(demand, existing)
      );
    });

    if (!matchesAllMembers) {
      continue;
    }

    for (let pair = existing.pair; pair < existing.pair + getEventSpan(existing); pair += 1) {
      // The five-pair limit is per teacher or group. A resource pair some member can still share
      // does not grow that resource's pair set, so only pairs blocked for every member count.
      if (isResourceEvent(resource, existing)) {
        resourcePairs.add(pair);
      }

      if (pair <= capacity) {
        occupied.add(pair);
      }
    }
  }

  return Math.max(
    0,
    Math.min(capacity - occupied.size, MAX_PAIRS_PER_SATURDAY - resourcePairs.size),
  );
}

function hasCapacityForRemainingMissing(
  context: SaturdayCompletionContext,
  missingIndex: number,
): boolean {
  const remainingSlice = context.missing.slice(missingIndex);
  const allEvents = [...context.fixedEvents, ...context.events];
  const sourceDates = new Set(context.sourceSaturdayDates);

  for (const { resource, members, pairCapacity: capacity } of context.capacityGroups) {
    const remaining = remainingSlice.filter((demand): boolean =>
      members.some((member): boolean => context.units[member].demand === demand),
    );

    if (remaining.length === 0) {
      continue;
    }

    let availableManual = 0;
    let availableUsed = 0;
    const availableUnused: number[] = [];

    for (const date of context.saturdayDates) {
      const available = countMemberOccupiedSaturdayPairs({
        resource,
        existingEvents: allEvents,
        date,
        members,
        units: context.units,
        capacity,
      });

      if (!sourceDates.has(date)) {
        availableManual += available;
      } else if (context.automaticMakeupDates.has(date)) {
        availableUsed += available;
      } else {
        availableUnused.push(available);
      }
    }

    availableUnused.sort((first, second): number => second - first);

    // Saturday-only demands may use any Saturday; weekday overflow only used source dates plus the unused budget.
    const unusedLimit = Math.max(0, context.maxAutomaticDates - context.automaticMakeupDates.size);
    const weekdayAvailable =
      availableUsed +
      availableUnused.slice(0, unusedLimit).reduce((sum, count): number => sum + count, 0);
    const totalAvailable =
      availableManual +
      availableUsed +
      availableUnused.reduce((sum, count): number => sum + count, 0);
    const remainingWeekday = remaining.filter((demand): boolean => !demand.isSaturdayOnly).length;

    if (remainingWeekday > weekdayAvailable || remaining.length > totalAvailable) {
      return false;
    }
  }

  return true;
}

/** Fast search-time overlap check (non-exam makeup events placed here span a single pair). */
function hasEventPlacementOverlap(
  context: SaturdayCompletionContext,
  event: ScheduledEvent,
): boolean {
  const eventEndPair = event.pair + getEventSpan(event);
  const isUnavailable = context.confirmedUnavailability.some(
    (entry): boolean =>
      entry.teacherId === event.teacherId &&
      entry.date === event.date &&
      entry.pair >= event.pair &&
      entry.pair < eventEndPair,
  );

  if (isUnavailable) {
    return true;
  }

  return [...context.fixedEvents, ...context.events].some(
    (existing): boolean =>
      existing.date === event.date &&
      existing.pair < eventEndPair &&
      existing.pair + getEventSpan(existing) > event.pair &&
      (existing.id === event.id ||
        (event.teacherId !== undefined && existing.teacherId === event.teacherId) ||
        hasStudentIntersection(event, existing)),
  );
}

function tryPlaceMissingOnDate({
  context,
  demand,
  date,
  orderedPairs,
  missingIndex,
}: MissingPlacementParams): boolean {
  const alreadyUsed = context.automaticMakeupDates.has(date);

  if (
    !alreadyUsed &&
    !demand.isSaturdayOnly &&
    context.automaticMakeupDates.size >= context.maxAutomaticDates
  ) {
    return false;
  }

  const sameDay = [...context.fixedEvents, ...context.events].filter(
    (existing): boolean => existing.date === date,
  );
  const previous =
    missingIndex > 0 && context.missing[missingIndex - 1] === demand
      ? context.events.at(-1)
      : undefined;

  for (const [pairRank, pair] of orderedPairs.entries()) {
    if (
      previous &&
      (date < previous.date ||
        (date === previous.date && pairRank <= orderedPairs.indexOf(previous.pair)))
    ) {
      continue;
    }

    const event = createScheduledEvent({
      demand,
      date,
      pair,
      isMakeupSaturday: demand.isSaturdayOnly ? undefined : true,
    });

    // A later pair may still fit: it can share an occupied pair with students of another elective.
    if (
      hasSaturdayCapacityConflict([...sameDay, event], context.fixedIds) ||
      hasEventPlacementOverlap(context, event)
    ) {
      continue;
    }

    const addedMakeupDate = !alreadyUsed && !demand.isSaturdayOnly;

    context.events.push(event);

    if (addedMakeupDate) {
      context.automaticMakeupDates.add(date);
    }

    if (completeMissing(context, missingIndex + 1)) {
      return true;
    }

    context.events.pop();

    if (addedMakeupDate) {
      context.automaticMakeupDates.delete(date);
    }

    if (context.stats.timedOut) {
      return false;
    }
  }

  return false;
}

export function completeMissing(context: SaturdayCompletionContext, missingIndex: number): boolean {
  if (hasTimedOut(context.stats)) {
    return false;
  }

  context.stats.statesExplored += 1;

  const currentSlots = toEventSlots([...context.fixedEvents, ...context.events]);
  const pendingLectures = context.missing
    .slice(missingIndex)
    .filter((demand): boolean => demand.teachingType === TIMETABLE_TEACHING_TYPE.LECTURE);

  if (context.getNewPrecedencePenalties(currentSlots, pendingLectures).length > 0) {
    return false;
  }

  if (!hasCapacityForRemainingMissing(context, missingIndex)) {
    return false;
  }

  if (missingIndex === context.missing.length) {
    return context.getNewPrecedencePenalties(currentSlots).length === 0;
  }

  const demand = context.missing[missingIndex];
  const maxPair = getLastAllowedPair(demand.hasLateSlotAuthorization);
  const orderedPairs = Array.from(
    { length: maxPair },
    (_, offset): number => offset + FIRST_PAIR,
  ).sort(
    (first, second): number =>
      computeSlotHeuristicCost({ demand, pair: first }) -
      computeSlotHeuristicCost({ demand, pair: second }),
  );
  // A manual makeup Saturday runs its configured weekday, so weekday overflow never lands on it.
  const eligibleDates = demand.isSaturdayOnly ? context.saturdayDates : context.sourceSaturdayDates;
  const orderedDates =
    demand.teachingType === TIMETABLE_TEACHING_TYPE.LECTURE
      ? eligibleDates
      : [...eligibleDates].sort(
          (first, second): number =>
            Number(context.automaticMakeupDates.has(second)) -
            Number(context.automaticMakeupDates.has(first)),
        );

  for (const date of orderedDates) {
    if (tryPlaceMissingOnDate({ context, demand, date, orderedPairs, missingIndex })) {
      return true;
    }

    if (context.stats.timedOut) {
      return false;
    }
  }

  return false;
}

export function completeSourceDays(
  context: SaturdayCompletionContext,
  sourceDayIndex: number,
  firstTarget: number,
): boolean {
  context.stats.statesExplored += 1;

  if (hasTimedOut(context.stats)) {
    return false;
  }

  if (sourceDayIndex === context.orderedSourceDays.length) {
    return completeMissing(context, 0);
  }

  if (
    context.sourceSaturdayDates.length - firstTarget <
    context.orderedSourceDays.length - sourceDayIndex
  ) {
    return false;
  }

  const [sourceDate, sourceEvents] = context.orderedSourceDays[sourceDayIndex];

  for (let target = firstTarget; target < context.sourceSaturdayDates.length; target += 1) {
    const date = context.sourceSaturdayDates[target];
    const replacements = sourceEvents.map((event): ScheduledEvent =>
      moveToMakeupSaturday(event, date, event.pair),
    );
    const combined = [...context.fixedEvents, ...context.events, ...replacements];

    if (
      hasSaturdayCapacityConflict(combined, context.fixedIds) ||
      !checkTimetableConflicts({
        events: combined,
        unavailability: context.confirmedUnavailability,
        fixedEventIds: context.fixedIds,
      }).isValid
    ) {
      continue;
    }

    context.events.push(...replacements);
    context.automaticMakeupDates.add(date);
    context.automaticMakeupDays.push({ date, sourceDate });

    if (completeSourceDays(context, sourceDayIndex + 1, target + 1)) {
      return true;
    }

    context.events.splice(context.events.length - replacements.length, replacements.length);
    context.automaticMakeupDates.delete(date);
    context.automaticMakeupDays.pop();

    if (context.stats.timedOut) {
      return false;
    }
  }

  return false;
}
