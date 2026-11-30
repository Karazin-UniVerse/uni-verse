import { ApiProperty } from '@nestjs/swagger';
import { IsDateString, IsInt, Matches, Max, Min } from 'class-validator';
import {
  ISO_DATE_PATTERN,
  TIMETABLE_WEEKDAY,
} from '@universe/core/constants/timetable';
import type { MakeupSaturdayRequest } from '@universe/core/types/timetable';

export class MakeupSaturdayDto implements MakeupSaturdayRequest {
  @ApiProperty({
    description: 'ISO date string (YYYY-MM-DD) of the makeup Saturday',
  })
  @Matches(ISO_DATE_PATTERN, {
    message: 'Date must be formatted as YYYY-MM-DD',
  })
  @IsDateString({ strict: true })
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
