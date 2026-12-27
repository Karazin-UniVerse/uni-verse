import type { Request, RequestHandler, Response } from 'express';
import morgan from 'morgan';

const CALENDAR_FEED_TOKEN_PATTERN =
  /(\/timetable\/calendar\/feed(?:\/|%2f))([^?#&\s"'<>]+)/gi;
const PRODUCTION_FORMAT =
  ':remote-addr - :remote-user [:date[clf]] ":method :redacted-url HTTP/:http-version" :status :res[content-length] ":redacted-referrer" ":user-agent"';
const DEVELOPMENT_FORMAT =
  ':method :redacted-url :status :response-time ms - :res[content-length]';
const MAX_DECODE_PASSES = 2;
const ASCII_CONTROL_LIMIT = 0x20;
const ASCII_DEL = 0x7f;

function sanitizeLogValue(value: string): string {
  let sanitized = '';

  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;

    if (code < ASCII_CONTROL_LIMIT || code === ASCII_DEL || ch === '"') {
      sanitized += `%${code.toString(16).padStart(2, '0')}`;
    } else {
      sanitized += ch;
    }
  }

  return sanitized;
}

function safeDecodeUriSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value.replaceAll(/%([0-9a-fA-F]{2})/g, (_match, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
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

  let logged = redactFeedTokens(value);
  let decodedValue = logged;

  // Keep decoding the already-redacted value: one URL can hold tokens at different encoding levels.
  for (let pass = 0; pass < MAX_DECODE_PASSES; pass += 1) {
    const nextValue = safeDecodeUriSegment(decodedValue);

    if (nextValue === decodedValue) {
      break;
    }

    decodedValue = nextValue;

    const decodedRedacted = redactFeedTokens(decodedValue);

    if (decodedRedacted !== decodedValue) {
      logged = decodedRedacted;
      decodedValue = decodedRedacted;
    }
  }

  return sanitizeLogValue(logged);
}

function redactFeedTokens(value: string): string {
  return value.replaceAll(CALENDAR_FEED_TOKEN_PATTERN, '$1[REDACTED]');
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
