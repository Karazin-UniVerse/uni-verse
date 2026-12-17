import React, { useId } from 'react';
import { Check, CheckCircle2, RefreshCw } from 'lucide-react';
import { Button, Spinner } from '@una';
import type { AcademicGroupResponse } from '@core/types/academic-groups';
import type {
  GenerateTimetableDraftResult,
  SafeTeacherResponse,
  TeacherSlotPreference,
} from '@core/types/timetable';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { DraftCandidates } from './DraftCandidates';
import { MakeupDaysNotice } from './MakeupDaysNotice';
import { SchedulePreview } from './SchedulePreview';
import type { PreviewEvent } from './SchedulePreview.types';
import styles from './TimetableManagement.module.scss';

type DraftResultsProps = {
  draft: GenerateTimetableDraftResult;
  semesterStartDate: string;
  selectedIndex: number;
  executionTimeMs: number;
  scheduledEventsCount: number;
  teachers: SafeTeacherResponse[];
  academicGroups: AcademicGroupResponse[];
  isPublished: boolean;
  isArchived: boolean;
  isPublishing: boolean;
  isGenerating: boolean;
  onSelect: (index: number) => void;
  onRegenerate: () => void;
  onPublish: () => void;
  onAdjust?: (event: PreviewEvent, weekday: number) => void;
  slotPreferences?: TeacherSlotPreference[];
  isAdjusting?: boolean;
};

/** A generated draft: how it was found, the variants to choose from and the chosen week. */
export const DraftResults: React.FC<DraftResultsProps> = ({
  draft,
  semesterStartDate,
  selectedIndex,
  executionTimeMs,
  scheduledEventsCount,
  teachers,
  academicGroups,
  isPublished,
  isArchived,
  isPublishing,
  isGenerating,
  onSelect,
  onRegenerate,
  onPublish,
  onAdjust,
  slotPreferences,
  isAdjusting = false,
}) => {
  const { formatMessage } = useLanguage();
  const titleId = useId();
  const selectedCandidate = draft.candidates[selectedIndex];
  const events = selectedCandidate?.events ?? [];
  const automaticMakeupDays = selectedCandidate?.automaticMakeupDays ?? [];
  const compactSaturdays =
    automaticMakeupDays.length === 0 ? (selectedCandidate?.automaticMakeupDates ?? []) : [];

  return (
    <section className={styles.draft} aria-labelledby={titleId}>
      <header className={styles.draftHeader}>
        <div className={styles.draftHeading}>
          <h3 id={titleId}>{formatMessage('timetable.draftTitle')}</h3>
          <p className={styles.draftMeta}>
            <span>{formatMessage('timetable.draftMeta', { count: draft.candidates.length })}</span>
            <strong>
              {formatMessage('timetable.executionTimeVal', { time: executionTimeMs })}
            </strong>
            <span>
              {formatMessage('timetable.statesExploredMeta', {
                count: draft.diagnostics.statesExplored,
              })}
            </span>
          </p>
        </div>
        <div className={styles.draftActions}>
          <Button
            type="button"
            variant="secondary"
            onClick={onRegenerate}
            disabled={isGenerating || isPublishing || isAdjusting}
          >
            <RefreshCw size={16} aria-hidden="true" /> {formatMessage('timetable.regenerate')}
          </Button>
          {isPublished || isArchived ? (
            <span className={styles.publishedBanner}>
              <CheckCircle2 size={18} aria-hidden="true" />{' '}
              {formatMessage(
                isArchived ? 'timetable.archivedVersion' : 'timetable.publishedSuccess',
              )}
            </span>
          ) : (
            <Button
              type="button"
              onClick={onPublish}
              disabled={isPublishing || isGenerating || isAdjusting || !selectedCandidate}
            >
              {isPublishing ? (
                <>
                  <Spinner
                    size="small"
                    className={styles.inlineSpinner}
                    ariaLabel={formatMessage('timetable.publishing')}
                  />{' '}
                  {formatMessage('timetable.publishing')}
                </>
              ) : (
                <>
                  <Check size={16} aria-hidden="true" />{' '}
                  {formatMessage('timetable.publishCandidate', { number: selectedIndex + 1 })}
                </>
              )}
            </Button>
          )}
        </div>
      </header>

      <div className={styles.draftBody}>
        <DraftCandidates
          candidates={draft.candidates}
          selectedIndex={selectedIndex}
          teachers={teachers}
          onSelect={onSelect}
          disabled={isPublishing || isGenerating || isAdjusting}
        />
        <div className={styles.previewSection}>
          <h4>{formatMessage('timetable.previewTitle')}</h4>
          <MakeupDaysNotice
            automaticMakeupDays={automaticMakeupDays}
            compactSaturdayDates={compactSaturdays}
            semesterStartDate={semesterStartDate}
          />
          {events.length > 0 ? (
            <SchedulePreview
              events={events}
              academicGroups={academicGroups}
              onAdjust={isPublished || isArchived ? undefined : onAdjust}
              teachers={teachers}
              slotPreferences={slotPreferences}
            />
          ) : (
            <div className={styles.emptyPreview}>
              {formatMessage('timetable.scheduledEventsCount', { count: scheduledEventsCount })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
