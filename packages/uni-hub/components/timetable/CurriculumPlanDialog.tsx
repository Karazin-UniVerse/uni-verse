import React from 'react';
import { CurriculumPlanDialogContent } from './CurriculumPlanDialogContent';
import type { CurriculumPlanDialogProps } from './CurriculumPlanDialog.types';

export const CurriculumPlanDialog: React.FC<CurriculumPlanDialogProps> = ({
  open,
  plans,
  onClose,
  onCreated,
}) => {
  if (!open) {
    return null;
  }

  return <CurriculumPlanDialogContent plans={plans} onClose={onClose} onCreated={onCreated} />;
};
