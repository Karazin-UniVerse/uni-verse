import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsDivisibleBy,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  ACADEMIC_HOURS_PER_PAIR,
  MAX_ACADEMIC_HOURS,
  MAX_DISCIPLINE_TITLE_LENGTH,
  MAX_MEETING_URL_LENGTH,
} from '@universe/core/constants/timetable';
import type { CreateTeachingAssignmentRequest } from '@universe/core/types/timetable';
import { TeachingType } from '@universe/database';
import { IsMeetingUrl, Trim } from './decorators';

export class CreateTeachingAssignmentDto implements CreateTeachingAssignmentRequest {
  @ApiProperty({ description: 'Curriculum plan ID' })
  @IsUUID()
  curriculumPlanId: string;

  @ApiProperty({
    description: 'Official title of discipline',
    maxLength: MAX_DISCIPLINE_TITLE_LENGTH,
  })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_DISCIPLINE_TITLE_LENGTH)
  disciplineTitle: string;

  @ApiProperty({ enum: TeachingType, description: 'Type of teaching' })
  @IsEnum(TeachingType)
  teachingType: TeachingType;

  @ApiProperty({
    description: 'Academic hours count',
    minimum: ACADEMIC_HOURS_PER_PAIR,
    maximum: MAX_ACADEMIC_HOURS,
  })
  @IsInt()
  @Min(ACADEMIC_HOURS_PER_PAIR)
  @Max(MAX_ACADEMIC_HOURS)
  @IsDivisibleBy(ACADEMIC_HOURS_PER_PAIR)
  academicHours: number;

  @ApiPropertyOptional({
    description: 'Assigned teacher user ID; may be unassigned for now',
    nullable: true,
  })
  @IsOptional()
  @IsUUID()
  teacherId?: string | null;

  @ApiPropertyOptional({
    description: 'Target academic group ID',
    nullable: true,
  })
  @ValidateIf(
    (dto: CreateTeachingAssignmentDto) =>
      (!dto.subgroupId && !dto.streamId) ||
      (dto.groupId !== undefined && dto.groupId !== null),
  )
  @IsUUID()
  @IsNotEmpty({
    message:
      'At least one of groupId, subgroupId, or streamId must be provided',
  })
  groupId?: string | null;

  @ApiPropertyOptional({
    description: 'Target academic subgroup ID',
    nullable: true,
  })
  @IsOptional()
  @IsUUID()
  subgroupId?: string | null;

  @ApiPropertyOptional({
    description: 'Target academic stream ID',
    nullable: true,
  })
  @IsOptional()
  @IsUUID()
  streamId?: string | null;

  @ApiPropertyOptional({
    default: false,
    description: 'Whether the discipline is Saturday-only',
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  isSaturdayOnly?: boolean;

  @ApiPropertyOptional({
    default: false,
    description: 'Authorized for late evening slots',
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  hasLateSlotAuthorization?: boolean;

  @ApiPropertyOptional({
    description: 'Online meeting URL',
    maxLength: MAX_MEETING_URL_LENGTH,
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsMeetingUrl()
  meetingUrl?: string;
}
