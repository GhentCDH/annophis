import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTestApp } from './support/create-test-app';

describe('OpenAPI', () => {
  let app: NestExpressApplication;
  beforeAll(async () => {
    app = await createTestApp(); // configureApp() sets up OpenAPI, as in main.ts
  });
  afterAll(async () => {
    await app.close();
  });

  it('documents the annotation endpoints with schemas generated from Zod', async () => {
    const res = await request(app.getHttpServer()).get('/docs-json').expect(200);
    expect(Object.keys(res.body.paths)).toEqual(expect.arrayContaining(['/annotations', '/annotations/{id}']));
    expect(JSON.stringify(res.body.components)).toContain('projectUri');
  });
});
