import React, { useId } from 'react';
import { Select, TextInput } from '@una';
import { MAX_STUDY_SEMESTER } from '@core/constants/timetable';
import { getSemesterOfYear } from '@core/utils/timetable/study-semester';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import type { CurriculumPlanFieldsProps, RequiredPlanField } from './CurriculumPlanDialog.types';
import dialog from './dialog.module.scss';

export const CurriculumPlanFields: React.FC<CurriculumPlanFieldsProps> = ({
  values,
  disabled,
  invalidFields,
  errorId,
  onChange,
}) => {
  const { formatMessage } = useLanguage();
  const baseId = useId();
  const semesterOptions = [1, 2].map((semester) => ({
    value: String(semester),
    label: formatMessage('timetable.planSemesterOption', { semester }),
  }));
  const studySemesterOptions = [
    { value: '', label: formatMessage('timetable.planStudySemesterNone') },
    ...Array.from({ length: MAX_STUDY_SEMESTER }, (_, index) => ({
      value: String(index + 1),
      label: formatMessage('timetable.planSemesterOption', { semester: index + 1 }),
    })),
  ];
  const validationProps = (
    field: RequiredPlanField,
  ): { name: RequiredPlanField; 'aria-invalid'?: true; 'aria-describedby'?: string } => {
    const isInvalid = invalidFields.includes(field);

    return {
      name: field,
      'aria-invalid': isInvalid || undefined,
      'aria-describedby': isInvalid ? errorId : undefined,
    };
  };

  return (
    <div className={dialog.fields}>
      <label className={dialog.field} htmlFor={`${baseId}-title`}>
        {formatMessage('timetable.planTitle')}
        <TextInput
          id={`${baseId}-title`}
          {...validationProps('title')}
          value={values.title}
          onChange={(event) => onChange({ title: event.target.value })}
          disabled={disabled}
        />
      </label>
      <label className={dialog.field} htmlFor={`${baseId}-faculty`}>
        {formatMessage('timetable.planFaculty')}
        <TextInput
          id={`${baseId}-faculty`}
          {...validationProps('faculty')}
          value={values.faculty}
          onChange={(event) => onChange({ faculty: event.target.value })}
          disabled={disabled}
        />
      </label>
      <label className={dialog.field} htmlFor={`${baseId}-year`}>
        {formatMessage('timetable.planAcademicYear')}
        <TextInput
          id={`${baseId}-year`}
          {...validationProps('academicYear')}
          value={values.academicYear}
          placeholder={formatMessage('timetable.planAcademicYearHint')}
          onChange={(event) => onChange({ academicYear: event.target.value })}
          disabled={disabled}
        />
      </label>
      <label className={dialog.field} htmlFor={`${baseId}-semester`}>
        {formatMessage('timetable.planSemester')}
        <Select
          id={`${baseId}-semester`}
          value={values.semester}
          options={semesterOptions}
          onChange={(semester) => onChange({ semester })}
          disabled={disabled || values.studySemester !== ''}
        />
      </label>
      <div className={dialog.field}>
        <label htmlFor={`${baseId}-study-semester`}>
          {formatMessage('timetable.planStudySemester')}
        </label>
        <Select
          id={`${baseId}-study-semester`}
          aria-describedby={`${baseId}-study-semester-hint`}
          value={values.studySemester}
          options={studySemesterOptions}
          onChange={(studySemester) =>
            onChange({
              studySemester,
              ...(studySemester
                ? { semester: String(getSemesterOfYear(Number(studySemester))) }
                : {}),
            })
          }
          disabled={disabled}
        />
        <span id={`${baseId}-study-semester-hint`} className={dialog.hint}>
          {formatMessage('timetable.planStudySemesterHint')}
        </span>
      </div>
    </div>
  );
};
