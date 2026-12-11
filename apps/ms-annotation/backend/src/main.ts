import 'reflect-metadata';

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { AppModule } from './app/app.module';

const bootstrap = async () => {
  const app = await NestFactory.create(AppModule);
  const port = Number(process.env['BACKEND_PORT'] ?? 3000);
  await app.listen(port);
  Logger.log(`ms-annotation listening on port ${port}`, 'Bootstrap');
};

void bootstrap();
