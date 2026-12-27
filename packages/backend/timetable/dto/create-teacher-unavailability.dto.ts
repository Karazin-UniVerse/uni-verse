import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { FIRST_PAIR, LAST_PAIR } from '@universe/core/constants/timetable';
import type { CreateTeacherUnavailabilityRequest } from '@universe/core/types/timetable';
import { IsIsoDate, Trim } from './decorators';

export class CreateTeacherUnavailabilityDto implements CreateTeacherUnavailabilityRequest {
  @ApiProperty({
    description: 'Date of unavailability (ISO date string YYYY-MM-DD)',
  })
  @IsIsoDate()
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
  @Trim()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
