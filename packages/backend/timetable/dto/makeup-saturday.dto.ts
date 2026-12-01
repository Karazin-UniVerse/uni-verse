import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';
import { TIMETABLE_WEEKDAY } from '@universe/core/constants/timetable';
import type { MakeupSaturdayRequest } from '@universe/core/types/timetable';
import { IsIsoDate } from './decorators';

export class MakeupSaturdayDto implements MakeupSaturdayRequest {
  @ApiProperty({
    description: 'ISO date string (YYYY-MM-DD) of the makeup Saturday',
  })
  @IsIsoDate()
  date: string;

  @ApiProperty({
    description: 'Weekday (1=Monday .. 5=Friday) whose timetable is followed',
    minimum: TIMETABLE_WEEKDAY.MONDAY,
    maximum: TIMETABLE_WEEKDAY.FRIDAY,
  })
  @IsInt()
  @Min(TIMETABLE_WEEKDAY.MONDAY)
  @Max(TIMETABLE_WEEKDAY.FRIDAY)
  followsWeekday: number;
}
