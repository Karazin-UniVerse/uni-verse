import React, { useCallback, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { Button, Tag, TextInput } from '@una';
import { TIMETABLE_ASSIGNMENT_TEACHING_TYPE } from '@core/constants/timetable';
import type { AcademicStreamResponse } from '@core/types/academic-groups';
import type { SafeTeacherResponse } from '@core/types/timetable';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { groupWorkloadByTitle } from './workload';
import { WorkloadTableRow, type WorkloadRowOptions } from './WorkloadTableRow';
import type { WorkloadEditor } from './useWorkloadEditor';
import styles from './TimetableManagement.module.scss';

type WorkloadTableProps = {
  editor: WorkloadEditor;
  teachers: SafeTeacherResponse[];
  streams: AcademicStreamResponse[];
  disabled: boolean;
};

/** The workload of a plan, grouped by discipline inside one semantic table. */
export const WorkloadTable: React.FC<WorkloadTableProps> = ({
  editor,
  teachers,
  streams,
  disabled,
}) => {
  const { formatMessage } = useLanguage();
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(() => new Set());
  const { workload, academicGroups } = editor;
  const workloadGroups = useMemo(() => groupWorkloadByTitle(workload), [workload]);

  const options = useMemo<WorkloadRowOptions>(() => {
    const teacherOptions = teachers.map((teacher) => ({
      value: teacher.id,
      label: teacher.name ?? teacher.id,
    }));

    return {
      teachingType: [
        {
          value: TIMETABLE_ASSIGNMENT_TEACHING_TYPE.LECTURE,
          label: formatMessage('timetable.typeLecture'),
        },
        {
          value: TIMETABLE_ASSIGNMENT_TEACHING_TYPE.PRACTICAL,
          label: formatMessage('timetable.typePractical'),
        },
        {
          value: TIMETABLE_ASSIGNMENT_TEACHING_TYPE.SEMINAR,
          label: formatMessage('timetable.typeSeminar'),
        },
        {
          value: TIMETABLE_ASSIGNMENT_TEACHING_TYPE.LABORATORY,
          label: formatMessage('timetable.typeLaboratory'),
        },
      ],
      groupOrStream: [
        ...academicGroups.map((group) => ({ value: group.id, label: group.code })),
        ...streams.map((stream) => ({ value: stream.id, label: stream.name })),
      ],
      teacher: [
        {
          value: '',
          label: formatMessage(
            teacherOptions.length === 0 ? 'timetable.noTeachers' : 'timetable.selectTeacher',
          ),
        },
        ...teacherOptions,
      ],
    };
  }, [academicGroups, formatMessage, streams, teachers]);

  const toggleGroup = useCallback((key: string): void => {
    setCollapsedGroups((previous) => {
      const next = new Set(previous);

      if (!next.delete(key)) {
        next.add(key);
      }

      return next;
    });
  }, []);

  return (
    <fieldset
      className={styles.tableContainer}
      aria-label={formatMessage('timetable.workloadTitle')}
      disabled={disabled}
    >
      <div className={styles.tableInner}>
        <table className={styles.workloadTable} role="table">
          <thead className={styles.tableHead} role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">
                {formatMessage('timetable.teachingType')}
              </th>
              <th scope="col" role="columnheader">
                {formatMessage('timetable.groupOrStream')}
              </th>
              <th scope="col" role="columnheader">
                {formatMessage('timetable.subgroup')}
              </th>
              <th scope="col" role="columnheader">
                {formatMessage('timetable.hours')}
              </th>
              <th scope="col" role="columnheader">
                {formatMessage('timetable.teacher')}
              </th>
              <th scope="col" role="columnheader">
                {formatMessage('timetable.saturdayOnly')}
              </th>
              <th scope="col" role="columnheader">
                {formatMessage('timetable.lateSlotAuth')}
              </th>
              <th scope="col" role="columnheader">
                {formatMessage('timetable.actions')}
              </th>
            </tr>
          </thead>
          {workloadGroups.map((group) => {
            const isCollapsed = collapsedGroups.has(group.key);
            const label = group.title || formatMessage('timetable.disciplineTitle');

            return (
              <tbody key={group.key} className={styles.workloadGroup} role="rowgroup">
                <tr className={styles.groupHeaderRow} role="row">
                  <td colSpan={8} role="cell">
                    <div className={styles.groupHeader}>
                      <Button
                        type="button"
                        variant="secondary"
                        size="small"
                        aria-expanded={!isCollapsed}
                        aria-label={formatMessage(
                          isCollapsed
                            ? 'timetable.expandDiscipline'
                            : 'timetable.collapseDiscipline',
                          { discipline: label },
                        )}
                        onClick={() => toggleGroup(group.key)}
                      >
                        {isCollapsed ? (
                          <ChevronRight size={14} aria-hidden="true" />
                        ) : (
                          <ChevronDown size={14} aria-hidden="true" />
                        )}
                      </Button>
                      <TextInput
                        value={group.title}
                        onChange={(event) =>
                          editor.renameDiscipline(
                            group.rows.map((row) => row.id),
                            event.target.value,
                          )
                        }
                        placeholder={formatMessage('timetable.disciplineTitle')}
                        aria-label={
                          group.title
                            ? formatMessage('timetable.disciplineTitleFor', {
                                discipline: group.title,
                              })
                            : formatMessage('timetable.disciplineTitle')
                        }
                      />
                      <Tag>{group.rows.length}</Tag>
                      <Button
                        type="button"
                        variant="secondary"
                        size="small"
                        disabled={!editor.canAddRow}
                        onClick={() => editor.addRow(group.title, group.key)}
                        aria-label={formatMessage('timetable.addWorkloadToDiscipline', {
                          discipline: label,
                        })}
                      >
                        <Plus size={14} aria-hidden="true" />
                      </Button>
                    </div>
                  </td>
                </tr>
                {!isCollapsed &&
                  group.rows.map((row) => (
                    <WorkloadTableRow
                      key={row.id}
                      row={row}
                      options={options}
                      academicGroups={academicGroups}
                      onUpdate={editor.updateRow}
                      onGroupOrStreamChange={editor.changeGroupOrStream}
                      onRemove={editor.removeRow}
                    />
                  ))}
              </tbody>
            );
          })}
        </table>
      </div>
    </fieldset>
  );
};
