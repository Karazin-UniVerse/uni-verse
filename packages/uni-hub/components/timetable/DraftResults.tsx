import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, CheckCircle2, RefreshCw } from 'lucide-react';
import { Button, Spinner } from '@una';
import { ConfirmModal } from '@ui';
import type { AcademicGroupResponse, AcademicStreamResponse } from '@core/types/academic-groups';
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
  streams: AcademicStreamResponse[];
  /** The workload changed after this draft was generated, so publishing it would put old data live. */
  isOutdated: boolean;
  isPublished: boolean;
  isArchived: boolean;
  isPublishing: boolean;
  isGenerating: boolean;
  onSelect: (index: number) => void;
  onRegenerate: () => void;
  onPublish: () => Promise<boolean>;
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
  streams,
  isOutdated,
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
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [publishCount, setPublishCount] = useState(0);
  const publishedBannerRef = useRef<HTMLSpanElement>(null);

  // The Publish button is gone after publishing, so keyboard focus moves to what replaced it.
  useEffect(() => {
    if (publishCount > 0) {
      publishedBannerRef.current?.focus();
    }
  }, [publishCount]);

  const handlePublish = async (): Promise<void> => {
    setIsConfirmOpen(false);

    if (await onPublish()) {
      setPublishCount((count) => count + 1);
    }
  };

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
            <span ref={publishedBannerRef} tabIndex={-1} className={styles.publishedBanner}>
              <CheckCircle2 size={18} aria-hidden="true" />{' '}
              {formatMessage(
                isArchived ? 'timetable.archivedVersion' : 'timetable.publishedSuccess',
              )}
            </span>
          ) : (
            <Button
              type="button"
              onClick={() => setIsConfirmOpen(true)}
              disabled={
                isOutdated || isPublishing || isGenerating || isAdjusting || !selectedCandidate
              }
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
        {isOutdated && !isPublished && !isArchived && (
          <output className={styles.draftOutdated}>
            {formatMessage('timetable.draftOutdated')}
          </output>
        )}
      </header>
      <ConfirmModal
        open={isConfirmOpen}
        onClose={() => setIsConfirmOpen(false)}
        onConfirm={() => void handlePublish()}
        title={formatMessage('timetable.publishConfirmTitle', { number: selectedIndex + 1 })}
        message={formatMessage('timetable.publishConfirmMessage')}
        cancelLabel={formatMessage('common.cancel')}
        confirmLabel={formatMessage('timetable.publishConfirm')}
        closeLabel={formatMessage('modal.close')}
        variant="warning"
      />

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
              streams={streams}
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
