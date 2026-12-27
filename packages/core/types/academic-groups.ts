import type { AcademicStudyForm, DegreeLevel } from '../constants/academic-groups.ts';

export type CreateAcademicGroupRequest = {
  code: string;
  degreeLevel: DegreeLevel;
  studyForm: AcademicStudyForm;
  entryYear: number;
  academicYear: string;
  subgroups?: string[];
};

export type AcademicSubgroupResponse = {
  id: string;
  name: string;
  academicGroupId: string;
};

export type AcademicGroupResponse = {
  id: string;
  code: string;
  degreeLevel?: DegreeLevel;
  studyForm?: AcademicStudyForm;
  entryYear?: number;
  academicYear?: string;
  subgroups?: AcademicSubgroupResponse[];
};

export type AcademicStreamResponse = {
  id: string;
  name: string;
};

export type SetAcademicMembershipRequest = {
  academicGroupId: string | null;
  academicSubgroupId?: string | null;
};
