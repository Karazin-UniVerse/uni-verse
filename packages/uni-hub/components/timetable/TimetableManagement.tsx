'use client';

import React, { useCallback, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DEFAULT_NOMINAL_WEEKS } from '@core/constants/timetable';
import type { CurriculumPlanResponse } from '@core/types/timetable';
import { useTimetableReferences } from '@uni-hub/hooks/useTimetableReferences';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import {
  semesterCalendarQueryOptions,
  semesterSlotPreferencesQueryOptions,
} from '@uni-hub/queries/timetable/queries';
import { CurriculumPlanDialog } from './CurriculumPlanDialog';
import { PlanSelectorBar } from './PlanSelectorBar';
import { TimetableDraftSection } from './TimetableDraftSection';
import { TimetableStatusBanners } from './TimetableStatusBanners';
import { useTimetableDraft } from './useTimetableDraft';
import { useWorkloadEditor } from './useWorkloadEditor';
import { WorkloadSection } from './WorkloadSection';
import { WorkloadSummary } from './WorkloadSummary';
import type { WorkloadRow } from './workload';
import styles from './TimetableManagement.module.scss';

type TimetableManagementProps = {
  initialPlanId?: string;
  initialWorkload?: WorkloadRow[];
};

export const TimetableManagement: React.FC<TimetableManagementProps> = ({
  initialWorkload,
  initialPlanId = '',
}): React.JSX.Element => {
  const { formatMessage } = useLanguage();
  const [chosenPlanId, setChosenPlanId] = useState(initialPlanId);
  const [calendarReady, setCalendarReady] = useState(false);
  const [compactSaturdays, setCompactSaturdays] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPlanDialogOpen, setIsPlanDialogOpen] = useState(false);
  const references = useTimetableReferences();
  const { plans, teachers, streams, addPlan } = references;
  const planId = chosenPlanId || plans[0]?.id || '';
  const selectedPlan = plans.find((plan) => plan.id === planId);
  const calendarQuery = useQuery({
    ...semesterCalendarQueryOptions(selectedPlan?.academicYear ?? '', selectedPlan?.semester ?? 1),
    retry: false,
  });
  const slotPreferencesQuery = useQuery(
    semesterSlotPreferencesQueryOptions(calendarQuery.data?.id ?? ''),
  );
  const isShortSemester =
    calendarQuery.data !== undefined && calendarQuery.data.teachingWeeks < DEFAULT_NOMINAL_WEEKS;
  const editor = useWorkloadEditor({ planId, initialWorkload, streams, onError: setError });
  const draft = useTimetableDraft({
    planId,
    canGenerate: calendarReady,
    semesterStartDate: calendarQuery.data?.startDate,
    excludedDates: calendarQuery.data?.excludedDates,
    compactSaturdays: isShortSemester && compactSaturdays,
    saveWorkload: editor.persist,
    onError: setError,
    slotPreferences: slotPreferencesQuery.data,
  });
  const isBusy = editor.isSaving || draft.isGenerating || draft.isAdjusting || draft.isPublishing;
  const hasPendingWorkload = editor.hasUnsavedChanges || isBusy;
  const { clear: clearWorkload } = editor;
  const { reset: resetDraft } = draft;

  const handleSelectPlan = useCallback(
    (id: string): void => {
      if (id === planId) {
        return;
      }

      setError(null);
      setCalendarReady(false);
      clearWorkload();
      resetDraft();
      setChosenPlanId(id);
    },
    [clearWorkload, planId, resetDraft],
  );

  const handlePlanCreated = (plan: CurriculumPlanResponse): void => {
    addPlan(plan);
    setIsPlanDialogOpen(false);
    handleSelectPlan(plan.id);
  };

  return (
    <div className={styles.root}>
      <header className={styles.header}>
        <h3>{formatMessage('timetable.managementTitle')}</h3>
      </header>

      <TimetableStatusBanners
        isReferencesError={references.isError}
        isWorkloadLoadError={editor.isLoadFailed}
        error={error}
        onRetryReferences={() => void references.refetch()}
        onRetryWorkload={() => void editor.refetch()}
      />

      <PlanSelectorBar
        planId={planId}
        plans={plans}
        disabled={hasPendingWorkload}
        onSelectPlan={handleSelectPlan}
        onOpenCreatePlan={() => setIsPlanDialogOpen(true)}
      />
      {isPlanDialogOpen && (
        <CurriculumPlanDialog
          open
          plans={plans}
          onClose={() => setIsPlanDialogOpen(false)}
          onCreated={handlePlanCreated}
        />
      )}

      {selectedPlan && (
        <WorkloadSummary
          key={planId}
          academicYear={selectedPlan.academicYear}
          semester={selectedPlan.semester}
          studySemester={selectedPlan.studySemester}
          workload={editor.workload}
          onCalendarReadyChange={setCalendarReady}
        />
      )}
      <WorkloadSection
        editor={editor}
        teachers={teachers}
        streams={streams}
        planId={planId}
        isBusy={isBusy}
        isGenerating={draft.isGenerating}
        calendarReady={calendarReady}
        isShortSemester={isShortSemester}
        compactSaturdays={compactSaturdays}
        onCompactSaturdaysChange={setCompactSaturdays}
        onGenerate={draft.generate}
      />

      <TimetableDraftSection
        draft={draft}
        semesterStartDate={calendarQuery.data?.startDate}
        teachers={teachers}
        academicGroups={editor.academicGroups}
        slotPreferences={slotPreferencesQuery.data}
      />
    </div>
  );
};
