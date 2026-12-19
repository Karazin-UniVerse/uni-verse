import { useCallback, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TIMETABLE_ASSIGNMENT_TEACHING_TYPE } from '@core/constants/timetable';
import type { AcademicGroupResponse, AcademicStreamResponse } from '@core/types/academic-groups';
import { useLanguage, type FormatMessage } from '@uni-hub/i18n/LanguageContext';
import { invalidateTeachingAssignments } from '@uni-hub/queries/timetable/cache';
import {
  academicGroupsQueryOptions,
  teachingAssignmentsQueryOptions,
} from '@uni-hub/queries/timetable/queries';
import { timetableApi } from '@uni-hub/services/api.timetable';
import {
  DEFAULT_WORKLOAD_ACADEMIC_HOURS,
  isValidWorkloadRow,
  mapAssignmentToWorkloadRow,
  toAssignmentPayload,
  withGroupOrStream,
  type WorkloadRow,
} from './workload';

type UseWorkloadEditorParams = {
  planId: string;
  streams: AcademicStreamResponse[];
  onError: (message: string | null) => void;
  initialWorkload?: WorkloadRow[];
};

type WorkloadDraftState = {
  planId: string;
  rows: WorkloadRow[] | null;
  dirtyRowIds: ReadonlySet<string>;
  deletedRowIds: ReadonlySet<string>;
  tempRowIds: ReadonlySet<string>;
};

const EMPTY_IDS: ReadonlySet<string> = new Set();

const getInitialTempIds = (rows?: WorkloadRow[]): ReadonlySet<string> =>
  new Set((rows ?? []).filter((row) => row.id.startsWith('row-')).map((row) => row.id));

const createFreshDraft = (planId: string, initialWorkload?: WorkloadRow[]): WorkloadDraftState => ({
  planId,
  rows: initialWorkload ?? null,
  dirtyRowIds: EMPTY_IDS,
  deletedRowIds: EMPTY_IDS,
  tempRowIds: getInitialTempIds(initialWorkload),
});

const withId = (ids: ReadonlySet<string>, id: string): Set<string> => new Set(ids).add(id);

const withoutId = (ids: ReadonlySet<string>, id: string): Set<string> => {
  const next = new Set(ids);

  next.delete(id);

  return next;
};

const isTemporaryRow = (id: string, tempRowIds: ReadonlySet<string>): boolean =>
  tempRowIds.has(id) || id.startsWith('row-');

// Backend assignment updates serialize on a timetable write lock, so mutations run one at a time.
const runSequentially = <T>(items: Iterable<T>, task: (item: T) => Promise<void>): Promise<void> =>
  [...items].reduce<Promise<void>>(
    (chain, item) => chain.then(() => task(item)),
    Promise.resolve(),
  );

const replaceRowId = (rows: WorkloadRow[], previousId: string, nextId?: string): WorkloadRow[] => {
  if (!nextId) {
    return rows;
  }

  return rows.map((row) => (row.id === previousId ? { ...row, id: nextId } : row));
};

const formatSaveError = (failure: unknown, formatMessage: FormatMessage): string => {
  if (failure instanceof Error && failure.message) {
    return formatMessage('timetable.saveWorkloadErrorDetail', { message: failure.message });
  }

  return formatMessage('timetable.saveWorkloadError');
};

export interface WorkloadEditor {
  workload: WorkloadRow[];
  academicGroups: AcademicGroupResponse[];
  isLoading: boolean;
  isSaving: boolean;
  isLoadFailed: boolean;
  hasUnsavedChanges: boolean;
  canAddRow: boolean;
  groupsQuery: ReturnType<typeof useQuery<AcademicGroupResponse[]>>;
  refetch: () => Promise<void>;
  addRow: (disciplineTitle?: string, groupKey?: string) => void;
  removeRow: (id: string) => void;
  updateRow: <K extends keyof WorkloadRow>(id: string, key: K, value: WorkloadRow[K]) => void;
  renameDiscipline: (ids: readonly string[], title: string) => void;
  changeGroupOrStream: (id: string, value: string) => void;
  persist: () => Promise<boolean>;
  save: () => Promise<void>;
  clear: () => void;
}

/** The editable workload table of one plan: loading, row edits and saving what changed. */
export function useWorkloadEditor({
  planId,
  streams,
  onError,
  initialWorkload,
}: UseWorkloadEditorParams): WorkloadEditor {
  const { formatMessage } = useLanguage();
  const queryClient = useQueryClient();
  const groupsQuery = useQuery(academicGroupsQueryOptions);
  const assignmentsBaseOptions = teachingAssignmentsQueryOptions(planId);
  const assignmentsQuery = useQuery({
    ...assignmentsBaseOptions,
    enabled: Boolean(planId.trim()) && !initialWorkload,
  });
  const academicGroups = useMemo(() => groupsQuery.data ?? [], [groupsQuery.data]);
  const loadedRows = useMemo(
    () => (assignmentsQuery.data ?? []).map(mapAssignmentToWorkloadRow),
    [assignmentsQuery.data],
  );
  const [draftState, setDraftState] = useState<WorkloadDraftState>(() =>
    createFreshDraft(planId, initialWorkload),
  );

  const activeDraft =
    draftState.planId === planId ? draftState : createFreshDraft(planId, initialWorkload);
  const workload = activeDraft.rows ?? loadedRows;

  const updateDraft = useCallback(
    (
      updater: (current: WorkloadDraftState, currentRows: WorkloadRow[]) => WorkloadDraftState,
    ): void => {
      setDraftState((previous) => {
        const current =
          previous.planId === planId ? previous : createFreshDraft(planId, initialWorkload);
        const currentRows = current.rows ?? loadedRows;

        return updater(current, currentRows);
      });
    },
    [initialWorkload, loadedRows, planId],
  );

  const editRow = useCallback(
    (id: string, change: (row: WorkloadRow) => WorkloadRow): void => {
      updateDraft((current, currentRows) => ({
        ...current,
        rows: currentRows.map((row) => (row.id === id ? change(row) : row)),
        dirtyRowIds: withId(current.dirtyRowIds, id),
      }));
    },
    [updateDraft],
  );

  const updateRow = useCallback(
    <K extends keyof WorkloadRow>(id: string, key: K, value: WorkloadRow[K]): void =>
      editRow(id, (row) => ({ ...row, [key]: value })),
    [editRow],
  );

  const renameDiscipline = useCallback(
    (ids: readonly string[], title: string): void => {
      updateDraft((current, currentRows) => ({
        ...current,
        rows: currentRows.map((row) =>
          ids.includes(row.id) ? { ...row, disciplineTitle: title } : row,
        ),
        dirtyRowIds: new Set([...current.dirtyRowIds, ...ids]),
      }));
    },
    [updateDraft],
  );

  const changeGroupOrStream = useCallback(
    (id: string, value: string): void =>
      editRow(id, (row) => withGroupOrStream({ row, value, groups: academicGroups, streams })),
    [academicGroups, editRow, streams],
  );

  const addRow = useCallback(
    (disciplineTitle = '', groupKey?: string): void => {
      const groupId = academicGroups[0]?.id;
      const streamId = groupId ? undefined : streams[0]?.id;

      if (!groupId && !streamId) {
        return;
      }

      const id = crypto.randomUUID();
      const nextGroupKey = groupKey ?? crypto.randomUUID();

      updateDraft((current, currentRows) => ({
        ...current,
        rows: [
          ...currentRows,
          {
            id,
            groupKey: nextGroupKey,
            disciplineTitle,
            teachingType: TIMETABLE_ASSIGNMENT_TEACHING_TYPE.LECTURE,
            academicHours: DEFAULT_WORKLOAD_ACADEMIC_HOURS,
            teacherId: undefined,
            groupId,
            subgroupId: undefined,
            streamId,
            isSaturdayOnly: false,
            hasLateSlotAuthorization: false,
          },
        ],
        dirtyRowIds: withId(current.dirtyRowIds, id),
        tempRowIds: withId(current.tempRowIds, id),
      }));
    },
    [academicGroups, streams, updateDraft],
  );

  const removeRow = useCallback(
    (id: string): void => {
      updateDraft((current, currentRows) => ({
        ...current,
        rows: currentRows.filter((row) => row.id !== id),
        dirtyRowIds: withoutId(current.dirtyRowIds, id),
        tempRowIds: withoutId(current.tempRowIds, id),
        deletedRowIds: isTemporaryRow(id, current.tempRowIds)
          ? current.deletedRowIds
          : withId(current.deletedRowIds, id),
      }));
    },
    [updateDraft],
  );

  const saveMutation = useMutation({
    mutationFn: async (targetPlanId: string): Promise<boolean> => {
      const snapshot = activeDraft;
      const rows = snapshot.rows ?? loadedRows;
      const dirtyRows = rows.filter((row) => snapshot.dirtyRowIds.has(row.id));

      if (dirtyRows.some((row) => !isValidWorkloadRow(row))) {
        onError(formatMessage('timetable.invalidWorkloadRows'));

        return false;
      }

      let hasMutated = false;

      try {
        await runSequentially(snapshot.deletedRowIds, async (id) => {
          await timetableApi.deleteTeachingAssignment(id);
          hasMutated = true;
          updateDraft((current, currentRows) => ({
            ...current,
            rows: currentRows,
            deletedRowIds: withoutId(current.deletedRowIds, id),
          }));
        });

        await runSequentially(dirtyRows, async (row) => {
          const payload = toAssignmentPayload(row, targetPlanId);

          if (isTemporaryRow(row.id, snapshot.tempRowIds)) {
            const created = await timetableApi.createTeachingAssignment(payload);
            const createdId = created?.data?.id;

            hasMutated = true;
            updateDraft((current, currentRows) => ({
              ...current,
              rows: replaceRowId(currentRows, row.id, createdId),
              dirtyRowIds: withoutId(current.dirtyRowIds, row.id),
              tempRowIds: withoutId(current.tempRowIds, row.id),
            }));

            return;
          }

          await timetableApi.updateTeachingAssignment(row.id, payload);
          hasMutated = true;
          updateDraft((current, currentRows) => ({
            ...current,
            rows: currentRows,
            dirtyRowIds: withoutId(current.dirtyRowIds, row.id),
          }));
        });
      } finally {
        if (hasMutated) {
          await invalidateTeachingAssignments(queryClient, targetPlanId);
        }
      }

      if (!initialWorkload) {
        setDraftState((previous) => {
          if (
            previous.planId !== targetPlanId ||
            previous.dirtyRowIds.size > 0 ||
            previous.deletedRowIds.size > 0 ||
            previous.tempRowIds.size > 0
          ) {
            return previous;
          }

          return { ...previous, rows: null };
        });
      }

      return true;
    },
  });

  const persist = useCallback(async (): Promise<boolean> => {
    if (saveMutation.isPending) {
      return false;
    }

    onError(null);

    try {
      return await saveMutation.mutateAsync(planId);
    } catch (error) {
      onError(formatSaveError(error, formatMessage));

      return false;
    }
  }, [formatMessage, onError, planId, saveMutation]);

  const save = useCallback(async (): Promise<void> => {
    await persist();
  }, [persist]);

  const clear = useCallback((): void => {
    setDraftState(createFreshDraft(planId, initialWorkload));
  }, [initialWorkload, planId]);

  const { refetch: refetchAssignments } = assignmentsQuery;
  const refetch = useCallback(async (): Promise<void> => {
    await refetchAssignments();
  }, [refetchAssignments]);

  const isLoadFailed = Boolean(planId.trim()) && !initialWorkload && assignmentsQuery.isError;
  const isLoading =
    groupsQuery.isLoading ||
    (Boolean(planId.trim()) && !initialWorkload && assignmentsQuery.isLoading);

  return {
    workload,
    academicGroups,
    isLoading,
    isSaving: saveMutation.isPending,
    isLoadFailed,
    hasUnsavedChanges: activeDraft.deletedRowIds.size > 0 || activeDraft.dirtyRowIds.size > 0,
    // A row added before the assignments load would replace them with a one-row draft.
    canAddRow: !isLoading && (academicGroups.length > 0 || streams.length > 0),
    groupsQuery,
    refetch,
    addRow,
    removeRow,
    updateRow,
    renameDiscipline,
    changeGroupOrStream,
    persist,
    save,
    clear,
  };
}
