import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsInt, Max, Min, ValidateIf } from 'class-validator';
import {
  MAX_SOLVER_CANDIDATES,
  MAX_SOLVER_TIMEOUT_MS,
} from '@universe/core/constants/timetable';
import type { GenerateTimetableRequest } from '@universe/core/types/timetable';

export class GenerateTimetableDto implements GenerateTimetableRequest {
  @ApiPropertyOptional({
    description: 'Maximum candidate solutions to return',
    minimum: 1,
    maximum: MAX_SOLVER_CANDIDATES,
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(MAX_SOLVER_CANDIDATES)
  maxCandidates?: number;

  @ApiPropertyOptional({
    description: 'Solver timeout in milliseconds',
    minimum: 1,
    maximum: MAX_SOLVER_TIMEOUT_MS,
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(MAX_SOLVER_TIMEOUT_MS)
  timeoutMs?: number;

  @ApiPropertyOptional({
    description:
      'Short semesters: use as few extra Saturdays as possible, mixing classes of different weekdays',
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  compactSaturdays?: boolean;
}
