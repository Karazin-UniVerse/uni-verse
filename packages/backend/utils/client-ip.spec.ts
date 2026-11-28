import type { Request } from 'express';
import { getClientIp } from './client-ip';

function requestFrom(ip: string, cfConnectingIp?: string): Request {
  return {
    ip,
    headers: cfConnectingIp ? { 'cf-connecting-ip': cfConnectingIp } : {},
  } as unknown as Request;
}

describe('getClientIp', () => {
  it('returns the peer address for a direct Cloud Run caller', () => {
    expect(getClientIp(requestFrom('203.0.113.7'))).toBe('203.0.113.7');
  });

  it('ignores CF-Connecting-IP sent by a caller outside Cloudflare', () => {
    expect(getClientIp(requestFrom('203.0.113.7', '198.51.100.1'))).toBe(
      '203.0.113.7',
    );
  });

  it.each(['173.245.48.10', '::ffff:173.245.48.10', '2606:4700::6810:84e5'])(
    'trusts CF-Connecting-IP when the peer %s is a Cloudflare edge',
    (edgeIp) => {
      expect(getClientIp(requestFrom(edgeIp, '198.51.100.1'))).toBe(
        '198.51.100.1',
      );
    },
  );

  it('keeps the Cloudflare edge address when CF-Connecting-IP is not an IP', () => {
    expect(getClientIp(requestFrom('173.245.48.10', 'not-an-ip'))).toBe(
      '173.245.48.10',
    );
  });

  it('returns an empty string when Express has no peer address', () => {
    expect(getClientIp({ headers: {} } as unknown as Request)).toBe('');
  });
});
