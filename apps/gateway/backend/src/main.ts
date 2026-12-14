import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { resolve } from 'node:path';

import { AppModule } from './app/app.module';
import { mountServiceHealth } from './service-health';
import { mountServiceProxy } from './service-proxy';

const bootstrap = async () => {
  // No body parser: the proxy streams request bodies to the services untouched.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  app.enableCors();
  const port = process.env.BACKEND_PORT || process.env.PORT || 3000;

  mountServiceHealth(app, port);
  mountServiceProxy(app);
  // Test page for the services' APIs (no auth!): dev only. `nx serve` runs from apps/gateway/backend.
  if (process.env.NODE_ENV !== 'production') {
    app.useStaticAssets(resolve(process.cwd(), 'dev-ui'), { prefix: '/dev-ui/' });
  }

  const config = new DocumentBuilder().setTitle('Gateway').setVersion('0.0.1').build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));

  await app.listen(port);
  Logger.log(`Application running on http://localhost:${port}`);
};

bootstrap();
