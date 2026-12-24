import React, { useId, useMemo, useState } from 'react';
import { SegmentedControl, TopicChips, type SegmentedControlItem, type TopicChipOption } from '@ui';
import { BREAKPOINTS } from '@core/constants/breakpoints';
import { useMediaQuery } from '@uni-hub/hooks/useMediaQuery';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { buildPreferenceIndex, buildPreviewSlots } from './helpers';
import { ScheduleDayAgenda } from './ScheduleDayAgenda';
import type { SchedulePreviewProps, ScheduleViewMode } from './SchedulePreview.types';
import { ScheduleWeekGrid } from './ScheduleWeekGrid';
import styles from './SchedulePreview.module.scss';

/** Draft events carry only the teacher id; the name comes from the teacher directory. */
const withTeacherNames = (
  events: SchedulePreviewProps['events'],
  teachers: NonNullable<SchedulePreviewProps['teachers']>,
): SchedulePreviewProps['events'] => {
  const names = new Map(teachers.map((teacher) => [teacher.id, teacher.name]));

  return events.map((event) => {
    const name = event.teacherId ? names.get(event.teacherId) : undefined;

    return name ? { ...event, teacherName: name } : event;
  });
};

export const SchedulePreview: React.FC<SchedulePreviewProps> = ({
  events,
  academicGroups,
  onAdjust,
  teachers = [],
  streams = [],
  slotPreferences = [],
}) => {
  const { formatMessage } = useLanguage();
  const [highlightTeacherId, setHighlightTeacherId] = useState('');
  const [chosenMode, setChosenMode] = useState<ScheduleViewMode | null>(null);
  const panelIdPrefix = useId();
  const isMobile = useMediaQuery('less', BREAKPOINTS.md);

  const preferences = useMemo(() => buildPreferenceIndex(slotPreferences), [slotPreferences]);
  const namedEvents = useMemo(() => withTeacherNames(events, teachers), [events, teachers]);
  const slots = useMemo(() => buildPreviewSlots(namedEvents), [namedEvents]);
  const teacherIds = [
    ...new Set(namedEvents.flatMap((event) => (event.teacherId ? [event.teacherId] : []))),
  ];
  const activeTeacherId = teacherIds.includes(highlightTeacherId) ? highlightTeacherId : '';
  const teacherChips: TopicChipOption[] = [
    { id: '', label: formatMessage('timetable.allTeachers') },
    ...teacherIds.map((teacherId) => ({
      id: teacherId,
      label:
        namedEvents.find((event) => event.teacherId === teacherId)?.teacherName ??
        formatMessage('timetable.teacher'),
    })),
  ];
  const mode = chosenMode ?? (isMobile ? 'day' : 'week');
  const modes: SegmentedControlItem<ScheduleViewMode>[] = [
    { id: 'week', label: formatMessage('timetable.viewWeek') },
    { id: 'day', label: formatMessage('timetable.viewDay') },
  ];
  const viewProps = {
    slots,
    academicGroups,
    streams,
    preferences,
    onAdjust,
    highlightTeacherId: activeTeacherId,
  };

  return (
    <div className={styles.root}>
      <SegmentedControl
        items={modes}
        selectedId={mode}
        panelIdPrefix={panelIdPrefix}
        ariaLabel={formatMessage('timetable.viewMode')}
        className={styles.viewSwitch}
        onSelect={setChosenMode}
      />

      {teacherIds.length > 0 && (
        <div className={styles.teacherFilter}>
          <TopicChips
            ariaLabel={formatMessage('timetable.showTeacherSlots')}
            options={teacherChips}
            selectedId={activeTeacherId}
            onSelect={setHighlightTeacherId}
          />
          {activeTeacherId && (
            <ul className={styles.slotLegend}>
              <li>
                <span className={`${styles.slotSwatch} ${styles.preferred}`} aria-hidden="true" />
                {formatMessage('timetable.slotPreferred')}
              </li>
              <li>
                <span className={`${styles.slotSwatch} ${styles.undesirable}`} aria-hidden="true" />
                {formatMessage('timetable.slotUndesirable')}
              </li>
            </ul>
          )}
        </div>
      )}

      {mode === 'week' ? (
        // The grid scrolls both ways and may hold nothing focusable, so the panel is the tab stop.
        <div
          role="tabpanel"
          id={`${panelIdPrefix}-week`}
          aria-label={formatMessage('timetable.viewWeek')}
          tabIndex={0}
          className={styles.weekGrid}
        >
          <ScheduleWeekGrid {...viewProps} />
        </div>
      ) : (
        <div
          role="tabpanel"
          id={`${panelIdPrefix}-day`}
          aria-label={formatMessage('timetable.viewDay')}
        >
          <ScheduleDayAgenda {...viewProps} />
        </div>
      )}
    </div>
  );
};
