import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsUrl,
  Matches,
  MaxLength,
  type ValidationOptions,
} from 'class-validator';
import { ISO_DATE_PATTERN } from '@universe/core/constants/date';
import { MAX_MEETING_URL_LENGTH } from '@universe/core/constants/timetable';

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

/** HTTPS link without embedded credentials: `https://trusted@attacker.example` is refused. */
export function IsMeetingUrl(): PropertyDecorator {
  return applyDecorators(
    MaxLength(MAX_MEETING_URL_LENGTH),
    IsUrl({
      protocols: ['https'],
      require_protocol: true,
      disallow_auth: true,
    }),
  );
}
