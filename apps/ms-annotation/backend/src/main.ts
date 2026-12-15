import 'reflect-metadata';

import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { AppModule } from './app/app.module';
import { configureApp } from './app/configure-app';
import type { Env } from './config/env.schema';

const bootstrap = async () => {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  configureApp(app);

  const config = app.get<ConfigService<Env, true>>(ConfigService);
  const host = config.get('HOST', { infer: true });
  const port = config.get('BACKEND_PORT', { infer: true });
  await app.listen(port, host);
  Logger.log(`ms-annotation listening on http://${host}:${port}`, 'Bootstrap');
};

void bootstrap();
