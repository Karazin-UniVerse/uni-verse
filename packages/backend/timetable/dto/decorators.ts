import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsUrl,
  Matches,
  MaxLength,
  registerDecorator,
  type ValidationOptions,
} from 'class-validator';
import { ISO_DATE_PATTERN } from '@universe/core/constants/date';
import { MAX_MEETING_URL_LENGTH } from '@universe/core/constants/timetable';
import { isValidAcademicYear } from '@universe/core/utils/timetable/calendar';

export function Trim(): PropertyDecorator {
  return Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );
}

export function IsAcademicYear(options?: ValidationOptions): PropertyDecorator {
  return (target: object, propertyName: string | symbol): void => {
    registerDecorator({
      name: 'isAcademicYear',
      target: target.constructor,
      propertyName: String(propertyName),
      options: {
        message:
          'Academic year must be consecutive years formatted as YYYY/YYYY',
        ...options,
      },
      validator: {
        validate(value: unknown): boolean {
          return typeof value === 'string' && isValidAcademicYear(value);
        },
      },
    });
  };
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
