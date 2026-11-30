import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';
import {
  ACADEMIC_YEAR_PATTERN,
  SEMESTERS_PER_YEAR,
} from '@universe/core/constants/timetable';
import type { GetSemesterCalendarQueryRequest } from '@universe/core/types/timetable';

export class GetSemesterCalendarQueryDto implements GetSemesterCalendarQueryRequest {
  @ApiProperty({ description: 'Academic year (e.g. 2026/2027)' })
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
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(SEMESTERS_PER_YEAR)
  semester: number;
}
