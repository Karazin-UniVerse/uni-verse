import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { MAX_STUDY_SEMESTER } from '@universe/core/constants/timetable';
import type { CreateCurriculumPlanRequest } from '@universe/core/types/timetable';
import { Trim } from './decorators';
import { SemesterScopeDto } from './semester-scope.dto';

export class CreateCurriculumPlanDto
  extends SemesterScopeDto
  implements CreateCurriculumPlanRequest
{
  @ApiProperty({ description: 'Faculty name', maxLength: 200 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  faculty: string;

  @ApiProperty({ description: 'Curriculum plan title', maxLength: 200 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @ApiPropertyOptional({
    description:
      'Study semester counted from the first year; its parity must match `semester`',
    minimum: 1,
    maximum: MAX_STUDY_SEMESTER,
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(MAX_STUDY_SEMESTER)
  studySemester?: number;

  @ApiPropertyOptional({ description: 'Draft status flag', default: true })
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  isDraft?: boolean;
}
