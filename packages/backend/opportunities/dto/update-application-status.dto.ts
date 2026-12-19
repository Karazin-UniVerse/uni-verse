import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OPPORTUNITY_OWNER_COMMENT_MAX_LENGTH } from '@universe/core/constants/opportunities';
import { ApplicationStatus } from '@universe/database';
import type { UpdateApplicationStatusRequest } from '@universe/core/types/opportunities';

export class UpdateApplicationStatusDto implements UpdateApplicationStatusRequest {
  @ApiProperty({ enum: ApplicationStatus })
  @IsEnum(ApplicationStatus)
  status: ApplicationStatus;

  @ApiProperty({ minimum: 0 })
  @IsInt()
  @Min(0)
  reapplyCount: number;

  @ApiPropertyOptional({ maxLength: OPPORTUNITY_OWNER_COMMENT_MAX_LENGTH })
  @IsString()
  @IsOptional()
  @MaxLength(OPPORTUNITY_OWNER_COMMENT_MAX_LENGTH)
  comment?: string;
}
