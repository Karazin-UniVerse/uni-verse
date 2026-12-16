import type { OccupancyKind, SlotPreference } from '../constants/timetable.ts';
import type {
  AutomaticMakeupDay,
  GenerateTimetableDiagnostics,
  GenerateTimetableParams,
  MakeupSaturdayRequest,
  ScheduledEvent,
  SoftPenalty,
  TeacherUnavailability,
  TeachingDemand,
  TimetableCandidate,
} from './timetable.ts';

export type EventSlot = {
  event: ScheduledEvent;
  dateMs: number;
  firstPair: number;
  lastPair: number;
};

export type DayOccupancy = {
  kind: OccupancyKind;
  id: string;
  date: string;
  pairs: Set<number>;
  eventIds: Set<string>;
};

export type CandidateSlot = {
  demandIndex: number;
  events: ScheduledEvent[];
  globalIndex: number;
  heuristicCost: number;
  pair: number;
  timeKeys: Set<string>;
  weekday: number;
  missingOccurrences?: ScheduledEvent[];
  materializedSourceDates?: Set<string>;
  layerIndex?: number;
  unitIndex?: number;
};

export type TimetableSearchParams = GenerateTimetableParams & {
  rotationMakeupDays?: AutomaticMakeupDay[];
};

export type DemandWeeklyCountsParams = {
  demand: TeachingDemand;
  teachingWeeks: number;
};

export type SchedulableDemandLayer = {
  nominalWeeklyCounts: number[];
  demand: TeachingDemand;
  demandIndex: number;
  layerIndex: number;
  requiredPairs: number;
  unitIndex: number;
  weeklyCounts: number[];
};

export type SlotHeuristicParams = {
  demand: TeachingDemand;
  pair: number;
};

export type CompactParams = {
  candidate: TimetableCandidate;
  fixedEvents: ScheduledEvent[];
  unavailability: TeacherUnavailability[];
  deadline: number;
};

export type PlacementParams = {
  event: ScheduledEvent;
  date: string;
  pair: number;
  working: ScheduledEvent[];
  context: Pick<CompactParams, 'fixedEvents' | 'unavailability'>;
};

export type RelocateParams = Pick<CompactParams, 'fixedEvents' | 'unavailability'> & {
  date: string;
  keptDates: string[];
  working: ScheduledEvent[];
};

export type ReservedSlotParams = {
  studySemester: number | undefined;
  weekday: number;
  firstPair: number;
  lastPair: number;
};

export type CreateScheduledEventParams = {
  demand: TeachingDemand;
  date: string;
  pair: number;
  isMakeupSaturday?: boolean;
};

export type ValidatedCalendarInputs = {
  startMs: number;
  excluded: Set<number>;
  makeupMs: number[];
};

export type CollectMakeupsParams = {
  makeupSaturdays: MakeupSaturdayRequest[];
  makeupMs: number[];
  startMs: number;
  teachingWeeks: number;
  weekday: number;
};

export type CapacityResource = {
  kind: OccupancyKind;
  id: string;
};

export type CapacityGroup = {
  resource: CapacityResource;
  members: number[];
  dateCapacities: number[];
  pairCapacity: number;
};

export type SolverSearchStats = {
  statesExplored: number;
  timedOut: boolean;
  startTime: number;
  timeoutMs: number;
};

export type SaturdayCompletionContext = {
  units: SchedulableDemandLayer[];
  capacityGroups: CapacityGroup[];
  fixedEvents: ScheduledEvent[];
  fixedIds: ReadonlySet<string>;
  confirmedUnavailability: TeacherUnavailability[];
  saturdayDates: string[];
  sourceSaturdayDates: string[];
  maxAutomaticDates: number;
  events: ScheduledEvent[];
  automaticMakeupDates: Set<string>;
  automaticMakeupDays: AutomaticMakeupDay[];
  orderedSourceDays: Array<[string, ScheduledEvent[]]>;
  missing: TeachingDemand[];
  stats: SolverSearchStats;
  getNewPrecedencePenalties: (slots: EventSlot[], pending?: TeachingDemand[]) => SoftPenalty[];
};

export type MissingPlacementParams = {
  context: SaturdayCompletionContext;
  demand: TeachingDemand;
  date: string;
  orderedPairs: number[];
  missingIndex: number;
};

export type SolverContext = {
  demands: TeachingDemand[];
  units: SchedulableDemandLayer[];
  unitCandidateSlots: CandidateSlot[][];
  unitMaxOccurrences: Map<number, number>;
  minimumDeficits: number[];
  capacityGroups: CapacityGroup[];
  conflicts: Array<Set<number> | undefined>;
  fixedEvents: ScheduledEvent[];
  fixedIds: ReadonlySet<string>;
  fixedSlots: EventSlot[];
  confirmedUnavailability: TeacherUnavailability[];
  unavailability: TeacherUnavailability[];
  preferences: NonNullable<GenerateTimetableParams['preferences']>;
  preferenceMap: Map<string, SlotPreference>;
  existingPrecedence: Set<string>;
  weekSaturdays: string[];
  saturdayDates: string[];
  sourceSaturdayDates: string[];
  firstMakeupDate: string;
  rotatesSourceDays: boolean;
  rotationMakeupDays: AutomaticMakeupDay[] | undefined;
  maxCandidates: number;
  maxAutomaticDates: number;
  assigned: Array<CandidateSlot | null>;
  assignedCount: number;
  candidates: TimetableCandidate[];
  candidateSignatures: Set<string>;
  stats: SolverSearchStats;
  getDiagnostics: (
    deficits?: GenerateTimetableDiagnostics['deficits'],
  ) => GenerateTimetableDiagnostics;
  getNewPrecedencePenalties: (slots: EventSlot[], pending?: TeachingDemand[]) => SoftPenalty[];
};

export type BuildCandidateSlotsParams = {
  unit: SchedulableDemandLayer;
  semesterStartMs: number;
  calendar: GenerateTimetableParams['calendar'];
  preferenceMap: Map<string, SlotPreference>;
  strictPreferences: boolean;
  maxAutomaticDates: number;
  rotatesSourceDays: boolean;
  rotationMakeupDays: AutomaticMakeupDay[] | undefined;
  confirmedUnavailability: TeacherUnavailability[];
  fixedByTimeKey: Map<string, ScheduledEvent[]>;
  unitMaxOccurrences: Map<number, number>;
  nextGlobalIndex: number;
  hasPreferences: boolean;
  stats: SolverSearchStats;
};

export type ValidateOccurrenceMoveParams = {
  event: ScheduledEvent;
  offset: number;
  newPair: number;
  startMs: number;
  endMs: number;
  calendar: GenerateTimetableParams['calendar'];
  now: Date;
};

export type CollectTypicalSourceLoadParams = {
  demands: TeachingDemand[];
  counts: number[][];
  teachingWeeks: number;
  startMs: number;
};

export type CollectEligibleSaturdayTargetsParams = {
  demands: TeachingDemand[];
  counts: number[][];
  teachingWeeks: number;
  startMs: number;
  typicalDayLoad: number;
};

export type CountMemberSaturdayPairsParams = {
  resource: CapacityResource;
  existingEvents: ScheduledEvent[];
  date: string;
  members: number[];
  units: SchedulableDemandLayer[];
  capacity: number;
};

export type ComputeMissingRotationParams = {
  unit: SchedulableDemandLayer;
  occurrences: Array<{ date: string; weekIndex: number; isMakeup?: boolean }>;
  semesterStartMs: number;
  weekday: number;
  pair: number;
};

export type ApplyRotationMakeupsParams = {
  missingOccurrences: ScheduledEvent[];
  rotationMakeupDays: AutomaticMakeupDay[];
  confirmedUnavailability: TeacherUnavailability[];
  fixedByTimeKey: Map<string, ScheduledEvent[]>;
};

export type CalculateDeficitsParams = {
  demands: TeachingDemand[];
  units: SchedulableDemandLayer[];
  unitCandidateSlots: CandidateSlot[][];
  unitMaxOccurrences: Map<number, number>;
};
