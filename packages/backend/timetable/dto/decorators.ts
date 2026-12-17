import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsDateString, Matches, type ValidationOptions } from 'class-validator';
import { ISO_DATE_PATTERN } from '@universe/core/constants/date';

export function Trim(): PropertyDecorator {
  return Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );
}

export function IsIsoDate(options?: ValidationOptions): PropertyDecorator {
  return applyDecorators(
    Matches(ISO_DATE_PATTERN, {
      ...options,
      message: 'Date must be formatted as YYYY-MM-DD',
    }),
    IsDateString({ strict: true }, options),
  );
}
