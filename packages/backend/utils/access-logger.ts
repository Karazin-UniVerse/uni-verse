import type { Request, RequestHandler, Response } from 'express';
import morgan from 'morgan';

const CALENDAR_FEED_TOKEN_PATTERN =
  /(\/timetable\/calendar\/feed(?:\/|%2f))(.+)/i;
const PRODUCTION_FORMAT =
  ':remote-addr - :remote-user [:date[clf]] ":method :redacted-url HTTP/:http-version" :status :res[content-length] ":redacted-referrer" ":user-agent"';
const DEVELOPMENT_FORMAT =
  ':method :redacted-url :status :response-time ms - :res[content-length]';
const MAX_DECODE_PASSES = 2;

function safeDecodeUriSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value.replace(/%([0-9a-fA-F]{2})/g, (_match, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    );
  }
}

export function redactCalendarFeedValue(value: string): string;
export function redactCalendarFeedValue(
  value: string | undefined,
): string | undefined;
export function redactCalendarFeedValue(value?: string): string | undefined {
  if (!value) {
    return value;
  }

  const separatorIndex = value.search(/[?#\s]/);
  const pathPart =
    separatorIndex === -1 ? value : value.slice(0, separatorIndex);
  const suffix = separatorIndex === -1 ? '' : value.slice(separatorIndex);

  if (CALENDAR_FEED_TOKEN_PATTERN.test(pathPart)) {
    return `${pathPart.replace(CALENDAR_FEED_TOKEN_PATTERN, '$1[REDACTED]')}${suffix}`;
  }

  let decodedPath = pathPart;

  for (let pass = 0; pass < MAX_DECODE_PASSES; pass += 1) {
    const nextPath = safeDecodeUriSegment(decodedPath);

    if (nextPath === decodedPath) {
      break;
    }

    decodedPath = nextPath;

    if (CALENDAR_FEED_TOKEN_PATTERN.test(decodedPath)) {
      return `${decodedPath.replace(CALENDAR_FEED_TOKEN_PATTERN, '$1[REDACTED]')}${suffix}`;
    }
  }

  return value;
}

morgan.token<Request, Response>('redacted-url', (request) =>
  redactCalendarFeedValue(request.originalUrl || request.url || ''),
);

morgan.token<Request, Response>('redacted-referrer', (request) => {
  const rawReferrer = request.headers.referer ?? request.headers.referrer;
  const referrer = Array.isArray(rawReferrer) ? rawReferrer[0] : rawReferrer;

  return redactCalendarFeedValue(referrer);
});

export function createAccessLogger(
  isProduction = process.env.NODE_ENV === 'production',
  stream?: morgan.StreamOptions,
): RequestHandler {
  const format = isProduction ? PRODUCTION_FORMAT : DEVELOPMENT_FORMAT;

  return morgan<Request, Response>(format, { stream });
}
