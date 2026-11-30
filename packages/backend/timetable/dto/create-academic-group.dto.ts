import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  ACADEMIC_YEAR_PATTERN,
  MAX_ENTRY_YEAR,
  MIN_ENTRY_YEAR,
} from '@universe/core/constants/timetable';
import type { CreateAcademicGroupRequest } from '@universe/core/types/timetable';

export class CreateAcademicGroupDto implements CreateAcademicGroupRequest {
  @ApiProperty({ description: 'Group code, e.g. CS-101', maxLength: 100 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  code: string;

  @ApiProperty({ description: 'Degree level, e.g. BACHELOR', maxLength: 100 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  degreeLevel: string;

  @ApiProperty({ description: 'Study form, e.g. FULL_TIME', maxLength: 100 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  studyForm: string;

  @ApiProperty({
    description: 'Entry year, e.g. 2026',
    minimum: MIN_ENTRY_YEAR,
    maximum: MAX_ENTRY_YEAR,
  })
  @IsInt()
  @Min(MIN_ENTRY_YEAR)
  @Max(MAX_ENTRY_YEAR)
  entryYear: number;

  @ApiProperty({ description: 'Academic year, e.g. 2026/2027' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @Matches(ACADEMIC_YEAR_PATTERN)
  academicYear: string;

  @ApiPropertyOptional({ description: 'Subgroup names', type: [String] })
  @ValidateIf((_, value) => value !== undefined)
  @Transform(({ value }: { value: unknown }) =>
    Array.isArray(value)
      ? value.map((item: unknown) =>
          typeof item === 'string' ? item.trim() : item,
        )
      : value,
  )
  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(50, { each: true })
  subgroups?: string[];
}
