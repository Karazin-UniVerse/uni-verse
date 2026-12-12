import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  ACADEMIC_STUDY_FORM,
  DEGREE_LEVEL,
  type AcademicStudyForm,
  type DegreeLevel,
} from '@universe/core/constants/academic-groups';
import {
  ACADEMIC_YEAR_PATTERN,
  MAX_ENTRY_YEAR,
  MIN_ENTRY_YEAR,
} from '@universe/core/constants/timetable';
import type { CreateAcademicGroupRequest } from '@universe/core/types/academic-groups';
import { Trim } from './decorators';

export class CreateAcademicGroupDto implements CreateAcademicGroupRequest {
  @ApiProperty({ description: 'Group code, e.g. CS-101', maxLength: 100 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  code: string;

  @ApiProperty({
    description: 'Degree level',
    enum: Object.values(DEGREE_LEVEL),
  })
  @Trim()
  @IsIn(Object.values(DEGREE_LEVEL))
  degreeLevel: DegreeLevel;

  @ApiProperty({
    description: 'Study form',
    enum: Object.values(ACADEMIC_STUDY_FORM),
  })
  @Trim()
  @IsIn(Object.values(ACADEMIC_STUDY_FORM))
  studyForm: AcademicStudyForm;

  @ApiProperty({
    description: 'Entry year, e.g. 2026',
    minimum: MIN_ENTRY_YEAR,
    maximum: MAX_ENTRY_YEAR,
  })
  @IsInt()
  @Min(MIN_ENTRY_YEAR)
  @Max(MAX_ENTRY_YEAR)
  entryYear: number;

  @ApiProperty({ description: 'Academic year, e.g. 2026/2027' })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @Matches(ACADEMIC_YEAR_PATTERN)
  academicYear: string;

  @ApiPropertyOptional({ description: 'Subgroup names', type: [String] })
  @ValidateIf((_, value) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => {
    if (!Array.isArray(value)) {
      return value;
    }

    return value.map((item: unknown) =>
      typeof item === 'string' ? item.trim() : item,
    );
  })
  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(50, { each: true })
  subgroups?: string[];
}
