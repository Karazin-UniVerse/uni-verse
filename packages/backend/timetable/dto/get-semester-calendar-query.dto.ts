import { ApiProperty, OmitType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';
import { SEMESTERS_PER_YEAR } from '@universe/core/constants/timetable';
import type { GetSemesterCalendarQueryRequest } from '@universe/core/types/timetable';
import { SemesterScopeDto } from './semester-scope.dto';

export class GetSemesterCalendarQueryDto
  extends OmitType(SemesterScopeDto, ['semester'] as const)
  implements GetSemesterCalendarQueryRequest
{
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
