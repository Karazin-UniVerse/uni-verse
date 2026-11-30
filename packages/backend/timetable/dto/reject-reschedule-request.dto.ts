import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { MAX_RESCHEDULE_REASON_LENGTH } from '@universe/core/constants/timetable';
import type { RejectRescheduleRequest } from '@universe/core/types/timetable';

export class RejectRescheduleRequestDto implements RejectRescheduleRequest {
  @ApiProperty({ maxLength: MAX_RESCHEDULE_REASON_LENGTH })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_RESCHEDULE_REASON_LENGTH)
  explanation: string;
}
