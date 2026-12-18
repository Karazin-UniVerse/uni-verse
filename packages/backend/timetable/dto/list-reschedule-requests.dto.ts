import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, Max, Min, ValidateIf } from 'class-validator';
import { RescheduleRequestStatus } from '@universe/database';
import {
  MAX_RESCHEDULE_PAGE,
  MAX_RESCHEDULE_PAGE_SIZE,
} from '@universe/core/constants/timetable';
import type { ListRescheduleRequestsQuery } from '@universe/core/types/timetable';

export class ListRescheduleRequestsDto implements ListRescheduleRequestsQuery {
  @ApiPropertyOptional({ minimum: 1, maximum: MAX_RESCHEDULE_PAGE })
  @ValidateIf((_, value) => value !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_RESCHEDULE_PAGE)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: MAX_RESCHEDULE_PAGE_SIZE })
  @ValidateIf((_, value) => value !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_RESCHEDULE_PAGE_SIZE)
  pageSize?: number;

  @ApiPropertyOptional({ enum: RescheduleRequestStatus })
  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(RescheduleRequestStatus)
  status?: RescheduleRequestStatus;
}
