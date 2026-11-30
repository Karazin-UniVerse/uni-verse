import React, { useId, useMemo, useRef, useState } from 'react';
import { SegmentedControl, type SegmentedControlItem } from '@ui';
import { BREAKPOINTS } from '@core/constants/breakpoints';
import { useMediaQuery } from '@uni-hub/hooks/useMediaQuery';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { buildPreferenceIndex, buildPreviewSlots, getRovingTargetIndex } from './helpers';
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
  slotPreferences = [],
}) => {
  const { formatMessage } = useLanguage();
  const [highlightTeacherId, setHighlightTeacherId] = useState('');
  const [chosenMode, setChosenMode] = useState<ScheduleViewMode | null>(null);
  const panelIdPrefix = useId();
  const teacherChipsRef = useRef<HTMLDivElement>(null);
  const isMobile = useMediaQuery('less', BREAKPOINTS.md);

  const preferences = useMemo(() => buildPreferenceIndex(slotPreferences), [slotPreferences]);
  const namedEvents = useMemo(() => withTeacherNames(events, teachers), [events, teachers]);
  const slots = useMemo(() => buildPreviewSlots(namedEvents), [namedEvents]);
  const teacherIds = [
    ...new Set(namedEvents.flatMap((event) => (event.teacherId ? [event.teacherId] : []))),
  ];
  const activeTeacherId = teacherIds.includes(highlightTeacherId) ? highlightTeacherId : '';
  const teacherChips = [
    { id: '', name: formatMessage('timetable.allTeachers') },
    ...teacherIds.map((teacherId) => ({
      id: teacherId,
      name:
        namedEvents.find((event) => event.teacherId === teacherId)?.teacherName ??
        formatMessage('timetable.teacher'),
    })),
  ];
  const mode = chosenMode ?? (isMobile ? 'day' : 'week');
  const modes: SegmentedControlItem<ScheduleViewMode>[] = [
    { id: 'week', label: formatMessage('timetable.viewWeek') },
    { id: 'day', label: formatMessage('timetable.viewDay') },
  ];
  const viewProps = { academicGroups, preferences, onAdjust, highlightTeacherId: activeTeacherId };

  const handleChipKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ): void => {
    const targetIndex = getRovingTargetIndex(event.key, currentIndex, teacherChips.length);
    const targetChip = targetIndex === null ? undefined : teacherChips[targetIndex];

    if (targetIndex === null || targetChip === undefined) {
      return;
    }

    event.preventDefault();
    setHighlightTeacherId(targetChip.id);
    teacherChipsRef.current
      ?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
      [targetIndex]?.focus();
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
          <div
            ref={teacherChipsRef}
            className={styles.teacherChips}
            role="radiogroup"
            aria-label={formatMessage('timetable.showTeacherSlots')}
          >
            {teacherChips.map((chip, index) => {
              const isChecked = activeTeacherId === chip.id;

              return (
                <button
                  key={chip.id || 'all'}
                  type="button"
                  role="radio"
                  aria-checked={isChecked}
                  tabIndex={isChecked ? 0 : -1}
                  className={styles.teacherChip}
                  onClick={() => setHighlightTeacherId(chip.id)}
                  onKeyDown={(event) => handleChipKeyDown(event, index)}
                >
                  {chip.name}
                </button>
              );
            })}
          </div>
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

      <div role="tabpanel" id={`${panelIdPrefix}-${mode}`}>
        {mode === 'week' ? (
          <ScheduleWeekGrid {...viewProps} slots={slots} />
        ) : (
          <ScheduleDayAgenda {...viewProps} slots={slots} />
        )}
      </div>
    </div>
  );
};
