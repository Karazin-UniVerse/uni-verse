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
} from './CurriculumPlanDialog.types';
import dialog from './dialog.module.scss';

export const CurriculumPlanDialogContent: React.FC<CurriculumPlanDialogContentProps> = ({
  plans,
  onClose,
  onCreated,
}) => {
  const { formatMessage } = useLanguage();
  const queryClient = useQueryClient();
  const baseId = useId();
  const formId = `${baseId}-form`;
  const [fields, setFields] = useState<CurriculumPlanFieldValues>(() => ({
    title: '',
    faculty: plans[0]?.faculty ?? '',
    academicYear: plans[0]?.academicYear ?? '',
    semester: '1',
    studySemester: '',
  }));
  const [validationError, setValidationError] = useState<string | null>(null);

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

  const handleSubmit = async (event: React.SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();

    if (createMutation.isPending) {
      return;
    }

    const payload: CreateCurriculumPlanRequest = {
      title: fields.title.trim(),
      faculty: fields.faculty.trim(),
      academicYear: fields.academicYear.trim(),
      semester: Number(fields.semester),
      studySemester,
    };

    if (!payload.title || !payload.faculty || !isValidAcademicYear(payload.academicYear)) {
      setValidationError(formatMessage('timetable.planRequiredFields'));

      return;
    }

    setValidationError(null);

    try {
      await createMutation.mutateAsync(payload);
    } catch {
      // Handled by createMutation.isError
    }
  };

  const errorMessage =
    validationError ?? (createMutation.isError ? formatMessage('timetable.planCreateError') : null);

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
      <form id={formId} className={dialog.form} onSubmit={(event) => void handleSubmit(event)}>
        <CurriculumPlanFields
          values={fields}
          disabled={isSaving}
          onChange={(patch) => {
            setValidationError(null);
            createMutation.reset();
            setFields((previous) => ({ ...previous, ...patch }));
          }}
        />

        {errorMessage && (
          <p className={dialog.alert} role="alert">
            {errorMessage}
          </p>
        )}
      </form>
    </Modal>
  );
};
