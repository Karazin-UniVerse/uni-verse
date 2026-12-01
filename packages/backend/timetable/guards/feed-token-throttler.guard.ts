import crypto from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';

const MAX_TRACKER_TOKEN_LENGTH = 128;

/**
 * Keys public ICS feed throttling by the SHA-256 digest of the URL token
 * instead of client IP so requests proxied through the Next.js `/api` rewrite
 * do not share one bucket and raw tokens are not stored in throttler memory.
 */
@Injectable()
export class FeedTokenThrottlerGuard extends ThrottlerGuard {
  protected getTracker(request: Request): Promise<string> {
    const token = request.params.token;

    if (typeof token !== 'string' || token.length === 0) {
      return Promise.resolve('anonymous');
    }

    // Guards run before validation, so cap input length before hashing.
    const digest = crypto
      .createHash('sha256')
      .update(token.slice(0, MAX_TRACKER_TOKEN_LENGTH))
      .digest('hex');

    return Promise.resolve(digest);
  }
}
