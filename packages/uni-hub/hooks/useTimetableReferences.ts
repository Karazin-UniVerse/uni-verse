import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AcademicStreamResponse } from '@core/types/academic-groups';
import type { CurriculumPlanResponse, SafeTeacherResponse } from '@core/types/timetable';
import { hasLoadFailed } from '@uni-hub/queries/load-state';
import { prependCurriculumPlan } from '@uni-hub/queries/timetable/cache';
import {
  academicStreamsQueryOptions,
  curriculumPlansQueryOptions,
  teachersQueryOptions,
} from '@uni-hub/queries/timetable/queries';

export interface TimetableReferences {
  plans: CurriculumPlanResponse[];
  teachers: SafeTeacherResponse[];
  streams: AcademicStreamResponse[];
  isLoading: boolean;
  isError: boolean;
  refetch: () => Promise<void>;
  addPlan: (plan: CurriculumPlanResponse) => void;
}

/** Loads the curriculum plans, teachers and streams the dean may pick from, so ids are never typed by hand. */
export function useTimetableReferences(): TimetableReferences {
  const queryClient = useQueryClient();
  const plansQuery = useQuery(curriculumPlansQueryOptions);
  const teachersQuery = useQuery(teachersQueryOptions);
  const streamsQuery = useQuery(academicStreamsQueryOptions);
  const { refetch: refetchPlans } = plansQuery;
  const { refetch: refetchTeachers } = teachersQuery;
  const { refetch: refetchStreams } = streamsQuery;

  const refetch = useCallback(async (): Promise<void> => {
    await Promise.all([refetchPlans(), refetchTeachers(), refetchStreams()]);
  }, [refetchPlans, refetchTeachers, refetchStreams]);

  const addPlan = useCallback(
    (plan: CurriculumPlanResponse): void => {
      prependCurriculumPlan(queryClient, plan);
    },
    [queryClient],
  );

  return {
    plans: plansQuery.data ?? [],
    teachers: teachersQuery.data ?? [],
    streams: streamsQuery.data ?? [],
    isLoading: plansQuery.isLoading || teachersQuery.isLoading || streamsQuery.isLoading,
    isError:
      hasLoadFailed(plansQuery) || hasLoadFailed(teachersQuery) || hasLoadFailed(streamsQuery),
    refetch,
    addPlan,
  };
}
