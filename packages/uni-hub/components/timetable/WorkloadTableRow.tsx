import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button, CheckBox, Select, TextInput } from '@una';
import {
  ACADEMIC_HOURS_PER_PAIR,
  MAX_ACADEMIC_HOURS,
  type TimetableAssignmentTeachingType,
} from '@core/constants/timetable';
import type { AcademicGroupResponse } from '@core/types/academic-groups';
import type { TranslationKey } from '@uni-hub/i18n/translations';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { getSelectedGroupOrStream, type WorkloadRow } from './workload';
import styles from './TimetableManagement.module.scss';

type Option<T extends string = string> = { value: T; label: string };

export type WorkloadRowOptions = {
  teachingType: Option<TimetableAssignmentTeachingType>[];
  groupOrStream: Option[];
  teacher: Option[];
};

type WorkloadTableRowProps = {
  row: WorkloadRow;
  options: WorkloadRowOptions;
  academicGroups: AcademicGroupResponse[];
  onUpdate: <K extends keyof WorkloadRow>(id: string, key: K, value: WorkloadRow[K]) => void;
  onGroupOrStreamChange: (id: string, value: string) => void;
  onRemove: (id: string) => void;
};

/** One editable assignment of a discipline: type, participants, hours, teacher and flags. */
export const WorkloadTableRow: React.FC<WorkloadTableRowProps> = ({
  row,
  options,
  academicGroups,
  onUpdate,
  onGroupOrStreamChange,
  onRemove,
}) => {
  const { formatMessage } = useLanguage();
  const [hoursDraft, setHoursDraft] = useState<string | null>(null);
  const selectedGroup = academicGroups.find(
    (group) => group.id === row.groupId || group.code === row.groupId,
  );
  const subgroups = selectedGroup?.subgroups ?? [];
  const discipline = row.disciplineTitle || formatMessage('timetable.disciplineTitle');
  const fieldLabel = (field: TranslationKey): string =>
    formatMessage('timetable.rowField', { field: formatMessage(field), discipline });

  const handleHoursChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const rawValue = event.target.value;

    setHoursDraft(rawValue);

    const parsed = rawValue.trim() === '' ? 0 : Number(rawValue);

    onUpdate(row.id, 'academicHours', Number.isNaN(parsed) ? 0 : parsed);
  };

  return (
    <tr role="row">
      <td role="cell" data-label={formatMessage('timetable.teachingType')}>
        <Select
          value={row.teachingType}
          options={options.teachingType}
          onChange={(value) => {
            const option = options.teachingType.find((candidate) => candidate.value === value);

            if (option) {
              onUpdate(row.id, 'teachingType', option.value);
            }
          }}
          aria-label={fieldLabel('timetable.teachingType')}
        />
      </td>
      <td role="cell" data-label={formatMessage('timetable.groupOrStream')}>
        <div className={styles.groupCell}>
          <Select
            value={getSelectedGroupOrStream(row, academicGroups)}
            options={options.groupOrStream}
            onChange={(value) => onGroupOrStreamChange(row.id, value)}
            aria-label={fieldLabel('timetable.groupOrStream')}
          />
        </div>
      </td>
      <td role="cell" data-label={formatMessage('timetable.subgroup')}>
        <div className={styles.subgroupCell}>
          <Select
            value={row.subgroupId ?? ''}
            options={[
              { value: '', label: formatMessage('timetable.subgroupAll') },
              ...subgroups.map(({ id, name }) => ({ value: id, label: name })),
            ]}
            onChange={(value) => onUpdate(row.id, 'subgroupId', value || undefined)}
            disabled={Boolean(row.streamId) || subgroups.length === 0}
            aria-label={fieldLabel('timetable.subgroup')}
          />
        </div>
      </td>
      <td role="cell" data-label={formatMessage('timetable.hours')}>
        <TextInput
          type="number"
          min={ACADEMIC_HOURS_PER_PAIR}
          max={MAX_ACADEMIC_HOURS}
          step={ACADEMIC_HOURS_PER_PAIR}
          value={hoursDraft ?? String(row.academicHours)}
          onChange={handleHoursChange}
          onBlur={() => setHoursDraft(null)}
          className={styles.hoursInput}
          aria-label={fieldLabel('timetable.hours')}
        />
      </td>
      <td
        role="cell"
        data-label={formatMessage('timetable.teacher')}
        className={row.teacherId ? undefined : styles.missingTeacher}
        title={row.teacherId ? undefined : formatMessage('timetable.teacherMissing')}
      >
        <Select
          value={row.teacherId ?? ''}
          options={options.teacher}
          onChange={(value) => onUpdate(row.id, 'teacherId', value || undefined)}
          aria-label={fieldLabel('timetable.teacher')}
        />
      </td>
      <td
        role="cell"
        className={styles.checkCell}
        data-label={formatMessage('timetable.saturdayOnly')}
      >
        <CheckBox
          variant="primary"
          checked={row.isSaturdayOnly}
          onChange={(event) => onUpdate(row.id, 'isSaturdayOnly', event.target.checked)}
          aria-label={formatMessage('timetable.saturdayOnlyRow', { discipline })}
        />
      </td>
      <td
        role="cell"
        className={styles.checkCell}
        data-label={formatMessage('timetable.lateSlotAuth')}
      >
        <CheckBox
          variant="primary"
          checked={row.hasLateSlotAuthorization}
          onChange={(event) => onUpdate(row.id, 'hasLateSlotAuthorization', event.target.checked)}
          aria-label={formatMessage('timetable.lateSlotAuthRow', { discipline })}
        />
      </td>
      <td role="cell" data-label={formatMessage('timetable.actions')}>
        <Button
          type="button"
          variant="secondary"
          size="small"
          onClick={() => onRemove(row.id)}
          aria-label={formatMessage('timetable.deleteRow', { discipline })}
        >
          <Trash2 size={14} aria-hidden="true" />
        </Button>
      </td>
    </tr>
  );
};
