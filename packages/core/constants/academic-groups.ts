export const DEGREE_LEVEL = {
  BACHELOR: 'BACHELOR',
  MASTER: 'MASTER',
  PHD: 'PHD',
} as const;

export type DegreeLevel = (typeof DEGREE_LEVEL)[keyof typeof DEGREE_LEVEL];

export const ACADEMIC_STUDY_FORM = {
  FULL_TIME: 'FULL_TIME',
  PART_TIME: 'PART_TIME',
} as const;

export type AcademicStudyForm = (typeof ACADEMIC_STUDY_FORM)[keyof typeof ACADEMIC_STUDY_FORM];

export const MIN_ENTRY_YEAR = 1990 as const;
export const MAX_ENTRY_YEAR = 2100 as const;
