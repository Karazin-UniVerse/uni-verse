import React, { useId, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Modal } from '@una';
import type { CreateCurriculumPlanRequest } from '@core/types/timetable';
import { isValidAcademicYear } from '@core/utils/timetable/calendar';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import { invalidateCurriculumPlans } from '@uni-hub/queries/timetable/cache';
import { timetableApi } from '@uni-hub/services/api.timetable';
import { CurriculumPlanFields } from './CurriculumPlanFields';
import type {
  CurriculumPlanDialogContentProps,
  CurriculumPlanFieldValues,
  RequiredPlanField,
} from './CurriculumPlanDialog.types';
import dialog from './dialog.module.scss';

function getInvalidFields(payload: CreateCurriculumPlanRequest): RequiredPlanField[] {
  const checks: [RequiredPlanField, boolean][] = [
    ['title', Boolean(payload.title)],
    ['faculty', Boolean(payload.faculty)],
    ['academicYear', isValidAcademicYear(payload.academicYear)],
  ];

  return checks.filter(([, isValid]) => !isValid).map(([field]) => field);
}

export const CurriculumPlanDialogContent: React.FC<CurriculumPlanDialogContentProps> = ({
  plans,
  onClose,
  onCreated,
}) => {
  const { formatMessage } = useLanguage();
  const queryClient = useQueryClient();
  const baseId = useId();
  const formId = `${baseId}-form`;
  const errorId = `${baseId}-error`;
  const [fields, setFields] = useState<CurriculumPlanFieldValues>(() => ({
    title: '',
    faculty: plans[0]?.faculty ?? '',
    academicYear: plans[0]?.academicYear ?? '',
    semester: '1',
    studySemester: '',
  }));
  const [invalidFields, setInvalidFields] = useState<RequiredPlanField[]>([]);

  const createMutation = useMutation({
    mutationFn: async (payload: CreateCurriculumPlanRequest) =>
      (await timetableApi.createCurriculumPlan(payload)).data,
    onSuccess: async (created) => {
      await invalidateCurriculumPlans(queryClient);
      onCreated(created);
    },
  });

  const isSaving = createMutation.isPending;
  const studySemester = fields.studySemester ? Number(fields.studySemester) : undefined;

  const handleSubmit = (event: React.SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();

    const payload: CreateCurriculumPlanRequest = {
      title: fields.title.trim(),
      faculty: fields.faculty.trim(),
      academicYear: fields.academicYear.trim(),
      semester: Number(fields.semester),
      studySemester,
    };

    const invalid = getInvalidFields(payload);

    setInvalidFields(invalid);

    if (invalid.length > 0) {
      const firstInvalid = event.currentTarget.elements.namedItem(invalid[0]);

      if (firstInvalid instanceof HTMLElement) {
        firstInvalid.focus();
      }

      return;
    }

    createMutation.mutate(payload);
  };

  const errorMessage =
    invalidFields.length > 0
      ? formatMessage('timetable.planRequiredFields')
      : createMutation.isError && formatMessage('timetable.planCreateError');

  return (
    <Modal
      open
      onClose={() => {
        if (!isSaving) onClose();
      }}
      title={formatMessage('timetable.planDialogTitle')}
      closeLabel={formatMessage('common.close')}
      width={560}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose} disabled={isSaving}>
            {formatMessage('common.cancel')}
          </Button>
          <Button type="submit" form={formId} disabled={isSaving}>
            {formatMessage(isSaving ? 'timetable.planCreating' : 'timetable.planCreate')}
          </Button>
        </>
      }
    >
      <form id={formId} className={dialog.form} onSubmit={handleSubmit}>
        <CurriculumPlanFields
          values={fields}
          disabled={isSaving}
          invalidFields={invalidFields}
          errorId={errorId}
          onChange={(patch) => {
            setInvalidFields([]);
            createMutation.reset();
            setFields((previous) => ({ ...previous, ...patch }));
          }}
        />

        {errorMessage && (
          <p id={errorId} className={dialog.alert} role="alert">
            {errorMessage}
          </p>
        )}
      </form>
    </Modal>
  );
};
