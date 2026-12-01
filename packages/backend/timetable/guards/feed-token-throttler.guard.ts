import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';

const MAX_TRACKER_TOKEN_LENGTH = 128;

/**
 * Keys public ICS feed throttling by the URL token instead of client IP so
 * requests proxied through the Next.js `/api` rewrite do not share one bucket.
 */
@Injectable()
export class FeedTokenThrottlerGuard extends ThrottlerGuard {
  protected getTracker(request: Request): Promise<string> {
    const token = request.params.token;

    // Guards run before validation, so cap the key length to bound throttler memory.
    return Promise.resolve(
      typeof token === 'string'
        ? token.slice(0, MAX_TRACKER_TOKEN_LENGTH)
        : 'anonymous',
    );
  }
}
