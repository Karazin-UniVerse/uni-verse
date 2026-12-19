import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { MAX_RESCHEDULE_REASON_LENGTH } from '@universe/core/constants/timetable';
import type { RejectRescheduleRequest } from '@universe/core/types/timetable';
import { Trim } from './decorators';

export class RejectRescheduleRequestDto implements RejectRescheduleRequest {
  @ApiProperty({ maxLength: MAX_RESCHEDULE_REASON_LENGTH })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_RESCHEDULE_REASON_LENGTH)
  explanation: string;
}
