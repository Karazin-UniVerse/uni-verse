import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsString, MaxLength, ValidateIf } from 'class-validator';
import type { ConfirmTeacherUnavailabilityRequest } from '@universe/core/types/timetable';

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
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(500)
  reason?: string;
}
