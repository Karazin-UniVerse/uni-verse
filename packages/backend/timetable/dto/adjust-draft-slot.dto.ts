import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsUUID, Max, Min } from 'class-validator';
import {
  FIRST_PAIR,
  LAST_PAIR,
  TIMETABLE_WEEKDAY,
} from '@universe/core/constants/timetable';
import type { AdjustDraftSlotRequest } from '@universe/core/types/timetable';

export class AdjustDraftSlotDto implements AdjustDraftSlotRequest {
  @ApiProperty()
  @IsUUID()
  teachingAssignmentId: string;

  @ApiProperty({
    minimum: TIMETABLE_WEEKDAY.MONDAY,
    maximum: TIMETABLE_WEEKDAY.SATURDAY,
  })
  @IsInt()
  @Min(TIMETABLE_WEEKDAY.MONDAY)
  @Max(TIMETABLE_WEEKDAY.SATURDAY)
  fromWeekday: number;

  @ApiProperty({ minimum: FIRST_PAIR, maximum: LAST_PAIR })
  @IsInt()
  @Min(FIRST_PAIR)
  @Max(LAST_PAIR)
  fromPair: number;

  @ApiProperty({
    minimum: TIMETABLE_WEEKDAY.MONDAY,
    maximum: TIMETABLE_WEEKDAY.SATURDAY,
  })
  @IsInt()
  @Min(TIMETABLE_WEEKDAY.MONDAY)
  @Max(TIMETABLE_WEEKDAY.SATURDAY)
  toWeekday: number;

  @ApiProperty({ minimum: FIRST_PAIR, maximum: LAST_PAIR })
  @IsInt()
  @Min(FIRST_PAIR)
  @Max(LAST_PAIR)
  toPair: number;
}
