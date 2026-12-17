import React from 'react';
import type { AcademicStreamResponse } from '@core/types/academic-groups';
import type { SafeTeacherResponse } from '@core/types/timetable';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { GroupsStatusBanner } from './GroupsStatusBanner';
import type { WorkloadEditor } from './useWorkloadEditor';
import { WorkloadActions } from './WorkloadActions';
import { WorkloadTable } from './WorkloadTable';
import styles from './TimetableManagement.module.scss';

type WorkloadSectionProps = {
  editor: WorkloadEditor;
  teachers: SafeTeacherResponse[];
  streams: AcademicStreamResponse[];
  planId: string;
  isBusy: boolean;
  isGenerating: boolean;
  calendarReady: boolean;
  isShortSemester: boolean;
  compactSaturdays: boolean;
  onCompactSaturdaysChange: (checked: boolean) => void;
  onGenerate: () => void;
};

/** Editable workload table paired with academic group status and save/generate actions. */
export const WorkloadSection: React.FC<WorkloadSectionProps> = ({
  editor,
  teachers,
  streams,
  planId,
  isBusy,
  isGenerating,
  calendarReady,
  isShortSemester,
  compactSaturdays,
  onCompactSaturdaysChange,
  onGenerate,
}) => {
  const { formatMessage } = useLanguage();

  return (
    <section className={styles.section}>
      <h3>{formatMessage('timetable.workloadTitle')}</h3>
      <GroupsStatusBanner editor={editor} />
      <WorkloadTable editor={editor} teachers={teachers} streams={streams} disabled={isBusy} />
      <WorkloadActions
        isAddDisabled={isBusy || !editor.canAddRow}
        isGenerating={isGenerating}
        isSaveDisabled={isBusy || !planId || editor.isLoadFailed || !editor.hasUnsavedChanges}
        isGenerateDisabled={isBusy || !planId || !calendarReady || editor.isLoadFailed}
        showCompactSaturdays={isShortSemester}
        compactSaturdays={compactSaturdays}
        onCompactSaturdaysChange={onCompactSaturdaysChange}
        onAddDiscipline={() => editor.addRow()}
        onSave={editor.save}
        onGenerate={onGenerate}
      />
    </section>
  );
};
