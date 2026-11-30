import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  FIRST_PAIR,
  ISO_DATE_PATTERN,
  LAST_PAIR,
} from '@universe/core/constants/timetable';
import type { CreateTeacherUnavailabilityRequest } from '@universe/core/types/timetable';

export class CreateTeacherUnavailabilityDto implements CreateTeacherUnavailabilityRequest {
  @ApiProperty({
    description: 'Date of unavailability (ISO date string YYYY-MM-DD)',
  })
  @Matches(ISO_DATE_PATTERN, {
    message: 'Date must be formatted as YYYY-MM-DD',
  })
  @IsDateString({ strict: true })
  @IsNotEmpty()
  date: string;

  @ApiProperty({
    description: 'Pair number (1..7)',
    minimum: FIRST_PAIR,
    maximum: LAST_PAIR,
  })
  @IsInt()
  @Min(FIRST_PAIR)
  @Max(LAST_PAIR)
  pair: number;

  @ApiPropertyOptional({
    description: 'Optional reason for unavailability',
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
