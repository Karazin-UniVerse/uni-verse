import type { NextConfig } from 'next';
import { trimTrailingSlashes } from './utils/url';

const apiBaseUrl = trimTrailingSlashes(process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001');

const isProduction = process.env.NODE_ENV === 'production';

// Report-only until the reports are clean. 'unsafe-inline' scripts: Next.js inlines its data in static pages, and nonces would make every page dynamic.
const contentSecurityPolicy = [
  "default-src 'self'",
  // React uses eval() in dev only.
  `script-src 'self' 'unsafe-inline'${isProduction ? '' : " 'unsafe-eval'"} https://accounts.google.com/gsi/client`,
  "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  // Moodle serves the profile avatars.
  "img-src 'self' data: https://moodle.universemvp.tech",
  "connect-src 'self' https://accounts.google.com/gsi/",
  "frame-src 'self' https://accounts.google.com/gsi/",
  // canvas-confetti runs in a blob worker.
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // Not DENY: Storybook shows its stories in a same-origin iframe.
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Content-Security-Policy-Report-Only', value: contentSecurityPolicy },
  // Production only: `dev:https` would make the browser cache HSTS for localhost and block plain http://localhost.
  // Keep the value equal to the helmet() one in packages/backend/main.ts.
  ...(isProduction ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000' }] : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  transpilePackages: ['@universe/ui', '@universe/core'],
  async headers(): Promise<{ source: string; headers: typeof securityHeaders }[]> {
    return [
      {
        // Everything except the /api proxy: helmet() on the backend sets the headers there.
        source: '/:path((?!api(?:/|$)).*)',
        headers: securityHeaders,
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: '/storybook',
        destination: '/storybook/index.html',
      },
      {
        source: '/storybook/',
        destination: '/storybook/index.html',
      },
      {
        source: '/api/:path*',
        destination: `${apiBaseUrl}/:path*`,
      },
    ];
  },
};

export default nextConfig;
