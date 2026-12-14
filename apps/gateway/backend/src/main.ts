import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

import { AppModule } from './app/app.module';
import { mountServiceHealth } from './service-health';

const bootstrap = async () => {
  const app = await NestFactory.create(AppModule);
  app.enableCors();
  const port = process.env.BACKEND_PORT || process.env.PORT || 3000;

  mountServiceHealth(app, port);

  const config = new DocumentBuilder().setTitle('Gateway').setVersion('0.0.1').build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));

  await app.listen(port);
  Logger.log(`Application running on http://localhost:${port}`);
};

bootstrap();
