import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
import type { RescheduleProposalInput } from '@universe/core/types/timetable';
import { RescheduleEventDto } from './reschedule-event.dto';

export class RescheduleRequestDto
  extends RescheduleEventDto
  implements RescheduleProposalInput
{
  @ApiProperty()
  @IsUUID()
  eventId: string;
}
