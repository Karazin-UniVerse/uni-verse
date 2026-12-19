import React from 'react';
import type { AcademicGroupResponse } from '@core/types/academic-groups';
import type { SafeTeacherResponse, TeacherSlotPreference } from '@core/types/timetable';
import { AdjustSlotDialog } from './AdjustSlotDialog';
import { DraftResults } from './DraftResults';
import type { TimetableDraftController } from './useTimetableDraft';

type TimetableDraftSectionProps = {
  draft: TimetableDraftController;
  teachers: SafeTeacherResponse[];
  academicGroups: AcademicGroupResponse[];
  semesterStartDate?: string;
  slotPreferences?: TeacherSlotPreference[];
};

/** Draft candidate preview paired with the slot-adjustment modal. */
export const TimetableDraftSection: React.FC<TimetableDraftSectionProps> = ({
  draft,
  teachers,
  academicGroups,
  semesterStartDate,
  slotPreferences,
}) => (
  <>
    {draft.draftResult && semesterStartDate && (
      <DraftResults
        draft={draft.draftResult}
        semesterStartDate={semesterStartDate}
        selectedIndex={draft.selectedCandidateIndex}
        executionTimeMs={draft.executionTimeMs}
        scheduledEventsCount={draft.scheduledEventsCount}
        teachers={teachers}
        academicGroups={academicGroups}
        isPublished={draft.isPublished}
        isArchived={draft.isArchived}
        isPublishing={draft.isPublishing}
        isGenerating={draft.isGenerating}
        onSelect={draft.selectCandidate}
        onRegenerate={() => void draft.generate()}
        onPublish={() => void draft.publish()}
        onAdjust={draft.canAdjust ? draft.startAdjust : undefined}
        isAdjusting={draft.isAdjusting}
        slotPreferences={slotPreferences}
      />
    )}
    <AdjustSlotDialog
      event={draft.adjustingEvent}
      weekdayOptions={draft.weekdayOptions}
      targetWeekday={draft.targetWeekday}
      targetPair={draft.targetPair}
      hasConflict={draft.adjustmentConflict}
      isSaving={draft.isAdjusting}
      error={draft.adjustmentError}
      onWeekdayChange={draft.changeTargetWeekday}
      onPairChange={draft.changeTargetPair}
      onClose={draft.closeAdjust}
      onSubmit={() => void draft.adjustSlot()}
    />
  </>
);
