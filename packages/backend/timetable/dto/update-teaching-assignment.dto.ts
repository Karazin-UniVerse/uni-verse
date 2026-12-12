import { ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsUrl,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { MAX_MEETING_URL_LENGTH } from '@universe/core/constants/timetable';
import type { UpdateTeachingAssignmentRequest } from '@universe/core/types/timetable';
import { CreateTeachingAssignmentDto } from './create-teaching-assignment.dto';

export class UpdateTeachingAssignmentDto
  extends PartialType(
    OmitType(CreateTeachingAssignmentDto, ['meetingUrl'] as const),
    {
      skipNullProperties: false,
    },
  )
  implements UpdateTeachingAssignmentRequest
{
  @ApiPropertyOptional({
    description: 'Target academic group ID',
    nullable: true,
  })
  @ValidateIf(
    (dto: UpdateTeachingAssignmentDto) =>
      dto.groupId !== undefined && dto.groupId !== null,
  )
  @IsNotEmpty()
  @IsUUID()
  override groupId?: string | null;

  @ApiPropertyOptional({
    description: 'Online meeting URL',
    maxLength: MAX_MEETING_URL_LENGTH,
    nullable: true,
  })
  @ValidateIf(
    (dto: UpdateTeachingAssignmentDto) =>
      dto.meetingUrl !== null &&
      dto.meetingUrl !== undefined &&
      dto.meetingUrl !== '',
  )
  @MaxLength(MAX_MEETING_URL_LENGTH)
  @IsUrl({ protocols: ['https'], require_protocol: true })
  meetingUrl?: string | null;
}
