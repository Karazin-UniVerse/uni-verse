import type { NextConfig } from 'next';

function trimTrailingSlashes(value: string): string {
  let end = value.length;

  while (end > 0 && value[end - 1] === '/') {
    end -= 1;
  }

  return value.slice(0, end);
}

const apiBaseUrl = trimTrailingSlashes(process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001');

const nextConfig: NextConfig = {
  /* config options here */
  transpilePackages: ['@universe/ui', '@universe/core'],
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
