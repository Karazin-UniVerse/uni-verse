'use client';

import React, { useCallback, useState } from 'react';
import { DEFAULT_NOMINAL_WEEKS } from '@core/constants/timetable';
import type { CurriculumPlanResponse } from '@core/types/timetable';
import { useTimetableReferences } from '@uni-hub/hooks/useTimetableReferences';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { hasLoadFailed } from '@uni-hub/queries/load-state';
import { CurriculumPlanDialog } from './CurriculumPlanDialog';
import { PlanSelectorBar } from './PlanSelectorBar';
import { TimetableDraftSection } from './TimetableDraftSection';
import { TimetableStatusBanners } from './TimetableStatusBanners';
import { useSemesterCalendar } from './useSemesterCalendar';
import { useTimetableDraft } from './useTimetableDraft';
import { useWorkloadEditor } from './useWorkloadEditor';
import { WorkloadSection } from './WorkloadSection';
import { WorkloadSummary } from './WorkloadSummary';
import styles from './TimetableManagement.module.scss';

type TimetableManagementProps = {
  initialPlanId?: string;
};

export const TimetableManagement: React.FC<TimetableManagementProps> = ({
  initialPlanId = '',
}): React.JSX.Element => {
  const { formatMessage } = useLanguage();
  const [chosenPlanId, setChosenPlanId] = useState(initialPlanId);
  // The shown draft was generated from an older workload than the saved one.
  const [isDraftOutdated, setIsDraftOutdated] = useState(false);
  const [calendarReady, setCalendarReady] = useState(false);
  const [compactSaturdays, setCompactSaturdays] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPlanDialogOpen, setIsPlanDialogOpen] = useState(false);
  const references = useTimetableReferences();
  const { plans, teachers, streams } = references;
  const planId = chosenPlanId || plans[0]?.id || '';

  // Pin the default plan, so a refetch that reorders the list cannot switch plans under the draft.
  if (!chosenPlanId && planId) {
    setChosenPlanId(planId);
  }

  const selectedPlan = plans.find((plan) => plan.id === planId);
  const { calendar: calendarQuery, preferences: slotPreferencesQuery } = useSemesterCalendar(
    selectedPlan?.academicYear ?? '',
    selectedPlan?.semester ?? 1,
  );
  const isShortSemester =
    calendarQuery.data !== undefined && calendarQuery.data.teachingWeeks < DEFAULT_NOMINAL_WEEKS;
  const editor = useWorkloadEditor({
    planId,
    streams,
    onError: setError,
    onSaved: () => setIsDraftOutdated(true),
  });
  const draft = useTimetableDraft({
    planId,
    canGenerate: calendarReady,
    semesterStartDate: calendarQuery.data?.startDate,
    excludedDates: calendarQuery.data?.excludedDates,
    compactSaturdays: isShortSemester && compactSaturdays,
    saveWorkload: editor.persist,
    onError: setError,
    onGenerated: () => setIsDraftOutdated(false),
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
      setCompactSaturdays(false);
      setIsDraftOutdated(false);
      clearWorkload();
      resetDraft();
      setChosenPlanId(id);
    },
    [clearWorkload, planId, resetDraft],
  );

  const handlePlanCreated = (plan: CurriculumPlanResponse): void => {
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
        isSlotPreferencesError={hasLoadFailed(slotPreferencesQuery)}
        error={error}
        onRetryReferences={() => void references.refetch()}
        onRetryWorkload={() => void editor.refetch()}
        onRetrySlotPreferences={() => void slotPreferencesQuery.refetch()}
      />

      <PlanSelectorBar
        planId={planId}
        plans={plans}
        isLoaded={references.arePlansLoaded}
        isLoadFailed={references.arePlansFailed}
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
          isWorkloadLoaded={editor.isLoaded}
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
        isOutdated={isDraftOutdated || editor.hasUnsavedChanges}
        semesterStartDate={calendarQuery.data?.startDate}
        teachers={teachers}
        academicGroups={editor.academicGroups}
        streams={streams}
        slotPreferences={slotPreferencesQuery.data}
      />
    </div>
  );
};
