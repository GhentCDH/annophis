import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

import { AppModule } from './app/app.module';

const bootstrap = async () => {
  const app = await NestFactory.create(AppModule);
  app.enableCors();
  const port = process.env.BACKEND_PORT || process.env.PORT || 3000;

  const config = new DocumentBuilder().setTitle('Text Service 1').setVersion('0.0.1').build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));

  await app.listen(port);
  Logger.log(`Application running on http://localhost:${port}`);
};

bootstrap();
