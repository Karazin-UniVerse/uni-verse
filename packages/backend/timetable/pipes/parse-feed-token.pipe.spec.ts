import { BadRequestException } from '@nestjs/common';
import { ParseFeedTokenPipe } from './parse-feed-token.pipe';

describe('ParseFeedTokenPipe', () => {
  const pipe = new ParseFeedTokenPipe();

  it.each([
    'a1b2c3d4e5f6g7h8',
    'valid_Token-1234567890_ABCDEF',
    'x'.repeat(128),
  ])('returns valid feed token %s unchanged', (token) => {
    expect(pipe.transform(token)).toBe(token);
  });

  it.each([
    '',
    'short-token',
    'x'.repeat(129),
    'invalid token with spaces 123456',
    'invalid.token!with@symbols#123456',
    null as unknown as string,
    undefined as unknown as string,
    1234567890123456 as unknown as string,
  ])('throws BadRequestException for invalid token %p', (invalidToken) => {
    expect(() => pipe.transform(invalidToken)).toThrow(BadRequestException);
  });
});
