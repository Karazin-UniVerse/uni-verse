import { ExecutionContext, Injectable } from '@nestjs/common';
import { normalizeIp, ThrottlerGuard } from '@nestjs/throttler';
import { AUTH_ROUTES } from '@universe/core/constants/routes';
import type { Request } from 'express';
import { CREDENTIALS_IP_THROTTLE } from '../../constants/auth';
import { getClientIp } from '../../utils/client-ip';

type CredentialsBody = { email?: unknown; username?: unknown };

// Mirrors Moodle's PARAM_USERNAME cleaning, so spellings Moodle treats as one login share one bucket.
// With `extendedusernamechars` on, Moodle keeps non-ASCII characters and internal spaces; off (its default), it strips them.
function toMoodleLogin(value: string): string {
  const cleaned = value.replaceAll('\0', '').trim().toLowerCase();

  if (process.env.MOODLE_EXTENDED_USERNAME_CHARS === 'true') {
    return cleaned;
  }

  // Non-extended PARAM_USERNAME strips whitespace and non-ASCII; logins made only of non-ASCII keep their compact form instead of all collapsing to ''.
  const compact = cleaned.replaceAll(/\s+/g, '');

  return compact.replaceAll(/[^-.@_a-z0-9]/g, '') || compact;
}

// Two buckets: the login each handler sends to Moodle, and the client IP from getClientIp.
@Injectable()
export class CredentialsThrottlerGuard extends ThrottlerGuard {
  // ThrottlerGuard checks buckets by ascending ttl and every check counts a hit; the IP bucket goes
  // first so a blocked address is stopped before it can spend any victim's login bucket.
  async onModuleInit(): Promise<void> {
    await super.onModuleInit();

    this.throttlers.sort(
      (first, second) =>
        Number(second.name === CREDENTIALS_IP_THROTTLE.name) -
        Number(first.name === CREDENTIALS_IP_THROTTLE.name),
    );
  }

  protected getTracker(request: Request): Promise<string> {
    const body = request.body as CredentialsBody | undefined;
    // Express matches routes case-insensitively and ignores one trailing slash, so compare the same way.
    const path = request.path.toLowerCase();
    const routeSuffix = `/${AUTH_ROUTES.MOODLE_LINK}`;
    const isMoodleLink =
      path.endsWith(routeSuffix) || path.endsWith(`${routeSuffix}/`);
    const login = isMoodleLink ? body?.username : body?.email;
    // Guards run before validation, so cap the key length here to bound throttler memory.
    const tracker =
      typeof login === 'string' ? toMoodleLogin(login).slice(0, 256) : '';

    return Promise.resolve(tracker || 'anonymous');
  }

  // Buckets are shared across register, login and Moodle link: all three check the same Moodle password.
  protected generateKey(
    context: ExecutionContext,
    tracker: string,
    throttlerName: string,
  ): string {
    if (throttlerName === CREDENTIALS_IP_THROTTLE.name) {
      const request = context.switchToHttp().getRequest<Request>();

      return `credentials:${throttlerName}:${normalizeIp(getClientIp(request))}`;
    }

    return `credentials:${throttlerName}:${tracker}`;
  }
}
