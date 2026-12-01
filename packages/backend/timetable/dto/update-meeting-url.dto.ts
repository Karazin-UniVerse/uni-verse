import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsUrl, MaxLength, ValidateIf } from 'class-validator';
import { MAX_MEETING_URL_LENGTH } from '@universe/core/constants/timetable';
import type { UpdateMeetingUrlRequest } from '@universe/core/types/timetable';

export class UpdateMeetingUrlDto implements UpdateMeetingUrlRequest {
  @ApiPropertyOptional({
    description: 'Online meeting URL',
    maxLength: MAX_MEETING_URL_LENGTH,
    nullable: true,
  })
  @ValidateIf(
    (dto: UpdateMeetingUrlDto) =>
      dto.meetingUrl !== null &&
      dto.meetingUrl !== undefined &&
      dto.meetingUrl !== '',
  )
  @MaxLength(MAX_MEETING_URL_LENGTH)
  @IsUrl({ protocols: ['https'], require_protocol: true })
  meetingUrl?: string | null;
}
