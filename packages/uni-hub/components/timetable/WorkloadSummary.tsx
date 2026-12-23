import React from 'react';
import { DEFAULT_NOMINAL_WEEKS, ELECTIVE_RESERVED_SLOT } from '@core/constants/timetable';
import { isReservedSlot } from '@core/utils/timetable/study-semester';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { SemesterSettings } from './SemesterSettings';
import { useSemesterCalendar } from './useSemesterCalendar';
import { summarizeWorkload, type WorkloadRow } from './workload';
import styles from './TimetableManagement.module.scss';

type WorkloadSummaryProps = {
  academicYear: string;
  semester: number;
  studySemester: number | null;
  workload: WorkloadRow[];
  isWorkloadLoaded: boolean;
  onCalendarReadyChange: (ready: boolean) => void;
};

/** What generation will work with: the semester, the load, unassigned classes and teacher slots. */
export const WorkloadSummary: React.FC<WorkloadSummaryProps> = ({
  academicYear,
  semester,
  studySemester,
  workload,
  isWorkloadLoaded,
  onCalendarReadyChange,
}) => {
  const { formatMessage } = useLanguage();
  const { calendar, preferences } = useSemesterCalendar(academicYear, semester);
  const teachingWeeks = calendar.data?.teachingWeeks ?? DEFAULT_NOMINAL_WEEKS;
  const stats = summarizeWorkload({
    workload,
    teachingWeeks,
    preferences: preferences.data ?? [],
  });
  const hasPreferenceStats = isWorkloadLoaded && preferences.data !== undefined;
  const noData = <strong>{formatMessage('timetable.summaryNoData')}</strong>;
  const hasElectiveSlot = isReservedSlot({
    studySemester: studySemester ?? undefined,
    weekday: ELECTIVE_RESERVED_SLOT.WEEKDAY,
    firstPair: ELECTIVE_RESERVED_SLOT.PAIR,
    lastPair: ELECTIVE_RESERVED_SLOT.PAIR,
  });

  return (
    <section className={styles.summary} aria-label={formatMessage('timetable.summarySectionLabel')}>
      <div className={styles.summaryCard}>
        <span className={styles.summaryLabel}>{formatMessage('timetable.semesterSettings')}</span>
        <SemesterSettings
          academicYear={academicYear}
          semester={semester}
          onReadyChange={onCalendarReadyChange}
        />
      </div>
      <div className={styles.summaryCard}>
        <span className={styles.summaryLabel}>{formatMessage('timetable.summaryWorkload')}</span>
        {isWorkloadLoaded ? (
          <>
            <strong>
              {formatMessage('timetable.summaryWorkloadValue', {
                count: stats.count,
                hours: stats.hours,
              })}
            </strong>
            <span className={styles.summaryHint}>
              {formatMessage('timetable.summaryPairsPerWeek', {
                pairs: stats.pairsPerWeek,
              })}
            </span>
          </>
        ) : (
          noData
        )}
        {hasElectiveSlot && (
          <span className={styles.summaryHint}>
            {formatMessage('timetable.summaryElectiveReserved')}
          </span>
        )}
      </div>
      <div
        className={`${styles.summaryCard} ${stats.unassignedCount > 0 ? styles.summaryWarning : ''}`}
      >
        <span className={styles.summaryLabel}>{formatMessage('timetable.summaryNoTeacher')}</span>
        {isWorkloadLoaded ? (
          <strong>
            {stats.unassignedCount > 0
              ? formatMessage('timetable.summaryNoTeacherValue', { count: stats.unassignedCount })
              : formatMessage('timetable.summaryAllAssigned')}
          </strong>
        ) : (
          noData
        )}
        {stats.unassignedCount > 0 && (
          <span className={styles.summaryHint}>
            {formatMessage('timetable.summaryNoTeacherHint')}
          </span>
        )}
      </div>
      <div className={styles.summaryCard}>
        <span className={styles.summaryLabel}>{formatMessage('timetable.summarySlots')}</span>
        {hasPreferenceStats ? (
          <strong>
            {formatMessage('timetable.summarySlotsValue', {
              filled: stats.filledPreferencesCount,
              total: stats.teacherCount,
            })}
          </strong>
        ) : (
          noData
        )}
        {hasPreferenceStats && stats.filledPreferencesCount < stats.teacherCount && (
          <span className={styles.summaryHint}>{formatMessage('timetable.summarySlotsHint')}</span>
        )}
      </div>
    </section>
  );
};
