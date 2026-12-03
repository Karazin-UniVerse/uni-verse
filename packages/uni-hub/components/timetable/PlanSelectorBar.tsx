import React, { useId, useMemo } from 'react';
import { Plus } from 'lucide-react';
import { Button, Select } from '@una';
import type { CurriculumPlanResponse } from '@core/types/timetable';
import { useLanguage } from '@uni-hub/i18n/LanguageContext';
import styles from './TimetableManagement.module.scss';

type PlanSelectorBarProps = {
  planId: string;
  plans: CurriculumPlanResponse[];
  disabled: boolean;
  onSelectPlan: (id: string) => void;
  onOpenCreatePlan: () => void;
};

/** Plan selector dropdown paired with the action to create a new curriculum plan. */
export const PlanSelectorBar: React.FC<PlanSelectorBarProps> = ({
  planId,
  plans,
  disabled,
  onSelectPlan,
  onOpenCreatePlan,
}) => {
  const { formatMessage } = useLanguage();
  const baseId = useId();

  const planOptions = useMemo(() => {
    if (plans.length === 0) {
      return [{ value: '', label: formatMessage('timetable.noPlans') }];
    }

    return plans.map((plan) => ({
      value: plan.id,
      label: formatMessage('timetable.planOption', {
        title: plan.title,
        academicYear: plan.academicYear,
        semester: plan.semester,
      }),
    }));
  }, [formatMessage, plans]);

  return (
    <section className={styles.planRow}>
      <label htmlFor={`${baseId}-planId`}>{formatMessage('timetable.planId')}</label>
      <Select
        id={`${baseId}-planId`}
        value={planId}
        options={planOptions}
        onChange={onSelectPlan}
        disabled={disabled}
        aria-label={formatMessage('timetable.planId')}
      />
      <Button type="button" variant="secondary" onClick={onOpenCreatePlan} disabled={disabled}>
        <Plus size={16} aria-hidden="true" /> {formatMessage('timetable.addPlan')}
      </Button>
    </section>
  );
};
