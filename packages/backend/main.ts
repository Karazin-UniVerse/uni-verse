import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { VALIDATION_PIPE_OPTIONS } from './constants/validation';
import { createAccessLogger } from './utils/access-logger';
import { configureBodyParsers } from './utils/body-parsers';
import { getCorsConfig } from './utils/cors.config';

const LOGGER = new Logger('Main');
const SWAGGER_CONFIG = new DocumentBuilder()
  .setTitle('UniHub API')
  .setDescription(
    'UniHub / UniVerse API documentation for Moodle integration and core services',
  )
  .setVersion('1.0')
  .addBearerAuth()
  .addCookieAuth('accessToken', undefined, 'accessToken')
  .addCookieAuth('refreshToken', undefined, 'refreshToken')
  .build();

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
  });

  const isProduction = process.env.NODE_ENV === 'production';

  // First, so CORS preflights, parser errors and Swagger responses get the headers too.
  // Local dev serves Swagger over plain HTTP, which upgrade-insecure-requests would break.
  // No HSTS in dev: `dev:https` proxies these headers to https://localhost, and a cached HSTS would block plain http://localhost for a year.
  // Keep the HSTS value equal to the one in packages/uni-hub/next.config.ts: /api shares its host, and browsers keep only the latest policy per host.
  app.use(
    helmet({
      strictTransportSecurity: isProduction && {
        maxAge: 31536000,
        includeSubDomains: false,
      },
      contentSecurityPolicy: {
        directives: { upgradeInsecureRequests: isProduction ? [] : null },
      },
    }),
  );
  configureBodyParsers(app);
  app.enableCors(getCorsConfig());

  if (!isProduction) {
    const document = SwaggerModule.createDocument(app, SWAGGER_CONFIG);

    SwaggerModule.setup('api', app, document);
  }

  app.use(createAccessLogger(isProduction));
  app.use(cookieParser());
  app.useGlobalPipes(new ValidationPipe(VALIDATION_PIPE_OPTIONS));

  const port = process.env.PORT ?? 3001;

  await app.listen(port);
  LOGGER.log(`Backend server running on http://localhost:${port}`);

  if (!isProduction) {
    LOGGER.log(
      `Swagger documentation available at http://localhost:${port}/api`,
    );
  }
}
void bootstrap();
