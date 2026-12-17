import { ApiProperty } from '@nestjs/swagger';
import { IsUrl, MaxLength, ValidateIf } from 'class-validator';
import { MAX_MEETING_URL_LENGTH } from '@universe/core/constants/timetable';
import type { UpdateMeetingUrlRequest } from '@universe/core/types/timetable';

export class UpdateMeetingUrlDto implements UpdateMeetingUrlRequest {
  @ApiProperty({
    description: 'Online meeting URL; null clears it',
    maxLength: MAX_MEETING_URL_LENGTH,
    nullable: true,
  })
  @ValidateIf((dto: UpdateMeetingUrlDto) => dto.meetingUrl !== null)
  @MaxLength(MAX_MEETING_URL_LENGTH)
  @IsUrl({ protocols: ['https'], require_protocol: true })
  meetingUrl!: string | null;
}
