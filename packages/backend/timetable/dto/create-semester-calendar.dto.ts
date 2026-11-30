import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  ACADEMIC_YEAR_PATTERN,
  ISO_DATE_PATTERN,
  MAX_TEACHING_WEEKS,
  SEMESTERS_PER_YEAR,
} from '@universe/core/constants/timetable';
import type { CreateSemesterCalendarRequest } from '@universe/core/types/timetable';
import { MakeupSaturdayDto } from './makeup-saturday.dto';

export class CreateSemesterCalendarDto implements CreateSemesterCalendarRequest {
  @ApiProperty({ description: 'Academic year, e.g. 2026/2027' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @Matches(ACADEMIC_YEAR_PATTERN)
  academicYear: string;

  @ApiProperty({
    description: 'Semester (1 or 2)',
    minimum: 1,
    maximum: SEMESTERS_PER_YEAR,
  })
  @IsInt()
  @Min(1)
  @Max(SEMESTERS_PER_YEAR)
  semester: number;

  @ApiProperty({
    description: 'Semester start date (ISO date string YYYY-MM-DD)',
  })
  @Matches(ISO_DATE_PATTERN, {
    message: 'Date must be formatted as YYYY-MM-DD',
  })
  @IsDateString({ strict: true })
  startDate: string;

  @ApiProperty({
    description: 'Number of teaching weeks',
    minimum: 1,
    maximum: MAX_TEACHING_WEEKS,
  })
  @IsInt()
  @Min(1)
  @Max(MAX_TEACHING_WEEKS)
  teachingWeeks: number;

  @ApiPropertyOptional({
    description: 'List of excluded dates (ISO date strings)',
    type: [String],
    default: [],
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(100)
  @Matches(ISO_DATE_PATTERN, {
    each: true,
    message: 'Date must be formatted as YYYY-MM-DD',
  })
  @IsDateString({ strict: true }, { each: true })
  excludedDates?: string[];

  @ApiPropertyOptional({
    description: 'Makeup Saturdays configuration',
    type: [MakeupSaturdayDto],
    default: [],
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => MakeupSaturdayDto)
  makeupSaturdays?: MakeupSaturdayDto[];
}
