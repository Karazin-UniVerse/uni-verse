import {
  BadRequestException,
  Injectable,
  type PipeTransform,
} from '@nestjs/common';

const FEED_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

@Injectable()
export class ParseFeedTokenPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (typeof value !== 'string' || !FEED_TOKEN_PATTERN.test(value)) {
      throw new BadRequestException('Invalid calendar subscription token');
    }

    return value;
  }
}
