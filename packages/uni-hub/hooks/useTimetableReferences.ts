import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AcademicStreamResponse } from '@core/types/academic-groups';
import type { CurriculumPlanResponse, SafeTeacherResponse } from '@core/types/timetable';
import { hasLoadFailed } from '@uni-hub/queries/load-state';
import {
  academicStreamsQueryOptions,
  curriculumPlansQueryOptions,
  teachersQueryOptions,
} from '@uni-hub/queries/timetable/queries';

export interface TimetableReferences {
  plans: CurriculumPlanResponse[];
  teachers: SafeTeacherResponse[];
  streams: AcademicStreamResponse[];
  arePlansLoaded: boolean;
  arePlansFailed: boolean;
  isLoading: boolean;
  isError: boolean;
  refetch: () => Promise<void>;
}

const EMPTY_PLANS: CurriculumPlanResponse[] = [];
const EMPTY_TEACHERS: SafeTeacherResponse[] = [];
const EMPTY_STREAMS: AcademicStreamResponse[] = [];

/** Loads the curriculum plans, teachers and streams the dean may pick from, so ids are never typed by hand. */
export function useTimetableReferences(): TimetableReferences {
  const plansQuery = useQuery(curriculumPlansQueryOptions);
  const teachersQuery = useQuery(teachersQueryOptions);
  const streamsQuery = useQuery(academicStreamsQueryOptions);
  const { refetch: refetchPlans } = plansQuery;
  const { refetch: refetchTeachers } = teachersQuery;
  const { refetch: refetchStreams } = streamsQuery;

  const refetch = useCallback(async (): Promise<void> => {
    await Promise.all([refetchPlans(), refetchTeachers(), refetchStreams()]);
  }, [refetchPlans, refetchTeachers, refetchStreams]);

  return {
    plans: plansQuery.data ?? EMPTY_PLANS,
    teachers: teachersQuery.data ?? EMPTY_TEACHERS,
    streams: streamsQuery.data ?? EMPTY_STREAMS,
    arePlansLoaded: plansQuery.data !== undefined,
    arePlansFailed: hasLoadFailed(plansQuery),
    isLoading: plansQuery.isLoading || teachersQuery.isLoading || streamsQuery.isLoading,
    isError:
      hasLoadFailed(plansQuery) || hasLoadFailed(teachersQuery) || hasLoadFailed(streamsQuery),
    refetch,
  };
}
