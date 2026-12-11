import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { cleanupOpenApiDoc } from 'nestjs-zod';

/** Swagger UI at /docs and the OpenAPI JSON at /docs-json, generated from the Zod DTOs. */
export const setupOpenApi = (app: INestApplication): void => {
  const config = new DocumentBuilder()
    .setTitle('annophis annotation storage (ms-annotation)')
    .setDescription('Stores annotations: create, read, replace, patch, delete and list.')
    .setVersion('0.1.0')
    // Swagger 'Try it out': through the gateway (one origin, admin login) or straight at this service
    .addServer('/api/ms-annotation', 'via the gateway')
    .addServer('/', 'this service directly')
    .addApiKey({ type: 'apiKey', in: 'header', name: 'X-Api-Key' }, 'api-key')
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, cleanupOpenApiDoc(document));
};
