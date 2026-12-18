import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsString, Max, Min } from 'class-validator';
import { SEMESTERS_PER_YEAR } from '@universe/core/constants/timetable';
import type { GetSemesterCalendarQueryRequest } from '@universe/core/types/timetable';
import { IsAcademicYear, Trim } from './decorators';

export class SemesterScopeDto implements GetSemesterCalendarQueryRequest {
  @ApiProperty({ description: 'Academic year, e.g. 2026/2027' })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @IsAcademicYear()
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
}
