import { ApiProperty } from '@nestjs/swagger';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { RescheduleScope } from '@universe/database';
import {
  FIRST_PAIR,
  LAST_PAIR,
  MAX_RESCHEDULE_REASON_LENGTH,
} from '@universe/core/constants/timetable';
import type { RescheduleEventRequest } from '@universe/core/types/timetable';
import { IsIsoDate, Trim } from './decorators';

export class RescheduleEventDto implements RescheduleEventRequest {
  @ApiProperty({ description: 'ISO date YYYY-MM-DD' })
  @IsIsoDate()
  newDate: string;

  @ApiProperty({ minimum: FIRST_PAIR, maximum: LAST_PAIR })
  @IsInt()
  @Min(FIRST_PAIR)
  @Max(LAST_PAIR)
  newPair: number;

  @ApiProperty({ enum: RescheduleScope })
  @IsEnum(RescheduleScope)
  scope: RescheduleScope;

  @ApiProperty({ maxLength: MAX_RESCHEDULE_REASON_LENGTH })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_RESCHEDULE_REASON_LENGTH)
  reason: string;
}
