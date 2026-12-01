import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { MAX_TEACHING_WEEKS } from '@universe/core/constants/timetable';
import type { CreateSemesterCalendarRequest } from '@universe/core/types/timetable';
import { IsIsoDate } from './decorators';
import { MakeupSaturdayDto } from './makeup-saturday.dto';
import { SemesterScopeDto } from './semester-scope.dto';

export class CreateSemesterCalendarDto
  extends SemesterScopeDto
  implements CreateSemesterCalendarRequest
{
  @ApiProperty({
    description: 'Semester start date (ISO date string YYYY-MM-DD)',
  })
  @IsIsoDate()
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
  @IsIsoDate({ each: true })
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
