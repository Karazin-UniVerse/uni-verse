import { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';

const NON_PRODUCTION_LOCAL_ORIGINS = [
  'http://localhost:3000',
  'https://localhost:3000',
  'http://localhost:3001',
] as const;

function parseConfiguredOrigins(rawOrigins: string | undefined): string[] {
  if (!rawOrigins) {
    return [];
  }

  return rawOrigins
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export function isAllowedOrigin(origin: string): boolean {
  if (!origin) {
    return false;
  }

  const isProduction = process.env.NODE_ENV === 'production';
  const allowedOrigins = [
    process.env.FRONTEND_URL,
    ...parseConfiguredOrigins(process.env.CORS_ALLOWED_ORIGINS),
    ...(!isProduction ? NON_PRODUCTION_LOCAL_ORIGINS : []),
    'https://universemvp.tech',
  ];

  return allowedOrigins.includes(origin);
}

export const getCorsConfig = (): CorsOptions => {
  return {
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin || isAllowedOrigin(origin)) {
        return callback(null, true);
      }

      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Cookie',
      'X-Requested-With',
      'Accept',
      'Origin',
    ],
    exposedHeaders: ['Set-Cookie'],
    preflightContinue: false,
    optionsSuccessStatus: 204,
  };
};
