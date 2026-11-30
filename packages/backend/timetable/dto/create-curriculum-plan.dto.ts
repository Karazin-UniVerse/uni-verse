import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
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
  ACADEMIC_YEAR_PATTERN,
  MAX_STUDY_SEMESTER,
  SEMESTERS_PER_YEAR,
} from '@universe/core/constants/timetable';
import type { CreateCurriculumPlanRequest } from '@universe/core/types/timetable';

export class CreateCurriculumPlanDto implements CreateCurriculumPlanRequest {
  @ApiProperty({ description: 'Faculty name', maxLength: 200 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  faculty: string;

  @ApiProperty({ description: 'Curriculum plan title', maxLength: 200 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @ApiProperty({ description: 'Academic year, e.g. 2026/2027' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @Matches(ACADEMIC_YEAR_PATTERN)
  academicYear: string;

  @ApiProperty({
    description: 'Semester number (1 or 2)',
    minimum: 1,
    maximum: SEMESTERS_PER_YEAR,
  })
  @IsInt()
  @Min(1)
  @Max(SEMESTERS_PER_YEAR)
  semester: number;

  @ApiPropertyOptional({
    description:
      'Study semester counted from the first year; its parity must match `semester`',
    minimum: 1,
    maximum: MAX_STUDY_SEMESTER,
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(MAX_STUDY_SEMESTER)
  studySemester?: number;

  @ApiPropertyOptional({ description: 'Draft status flag', default: true })
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  isDraft?: boolean;
}
