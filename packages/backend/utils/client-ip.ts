import { BlockList, isIP } from 'node:net';
import type { Request } from 'express';
import {
  CLOUDFLARE_IPV4_RANGES,
  CLOUDFLARE_IPV6_RANGES,
} from '../constants/cloudflare';

const CLOUDFLARE_NETWORKS = new BlockList();

for (const range of CLOUDFLARE_IPV4_RANGES) {
  const [address, prefix] = range.split('/');

  CLOUDFLARE_NETWORKS.addSubnet(address, Number(prefix), 'ipv4');
}

for (const range of CLOUDFLARE_IPV6_RANGES) {
  const [address, prefix] = range.split('/');

  CLOUDFLARE_NETWORKS.addSubnet(address, Number(prefix), 'ipv6');
}

function isCloudflareIp(ip: string): boolean {
  const family = isIP(ip);

  if (family === 0) {
    return false;
  }

  return CLOUDFLARE_NETWORKS.check(ip, family === 6 ? 'ipv6' : 'ipv4');
}

// `request.ip` is the address the Cloud Run front end saw (`trust proxy` is 1 in main.ts).
// CF-Connecting-IP is trusted only when that address is Cloudflare's, so a direct run.app caller cannot spoof it.
export function getClientIp(request: Request): string {
  const peerIp = request.ip ?? '';
  const cloudflareClientIp = request.headers['cf-connecting-ip'];

  if (
    typeof cloudflareClientIp === 'string' &&
    isIP(cloudflareClientIp) !== 0 &&
    isCloudflareIp(peerIp)
  ) {
    return cloudflareClientIp;
  }

  return peerIp;
}
