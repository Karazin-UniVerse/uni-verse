import type { CurriculumPlanResponse } from '@core/types/timetable';

export type CurriculumPlanFieldValues = {
  title: string;
  faculty: string;
  academicYear: string;
  semester: string;
  studySemester: string;
};

export type CurriculumPlanDialogProps = {
  open: boolean;
  plans: CurriculumPlanResponse[];
  onClose: () => void;
  onCreated: (plan: CurriculumPlanResponse) => void;
};

export type CurriculumPlanDialogContentProps = Omit<CurriculumPlanDialogProps, 'open'>;

export type RequiredPlanField = 'title' | 'faculty' | 'academicYear';

export type CurriculumPlanFieldsProps = {
  values: CurriculumPlanFieldValues;
  disabled: boolean;
  invalidFields: RequiredPlanField[];
  errorId: string;
  onChange: (patch: Partial<CurriculumPlanFieldValues>) => void;
};
