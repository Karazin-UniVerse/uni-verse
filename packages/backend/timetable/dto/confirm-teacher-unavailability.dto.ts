import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsString, MaxLength, ValidateIf } from 'class-validator';
import type { ConfirmTeacherUnavailabilityRequest } from '@universe/core/types/timetable';
import { Trim } from './decorators';

export class ConfirmTeacherUnavailabilityDto implements ConfirmTeacherUnavailabilityRequest {
  @ApiProperty({
    description: 'Whether the unavailability request is confirmed',
  })
  @IsBoolean()
  isConfirmed: boolean;

  @ApiPropertyOptional({
    description: 'Optional administrative note or confirmation reason',
    maxLength: 500,
  })
  @ValidateIf((_, value) => value !== undefined)
  @Trim()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
