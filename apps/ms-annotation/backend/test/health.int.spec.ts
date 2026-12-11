import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { HealthResponse } from '@annophis/contracts';

import { createTestApp } from './support/create-test-app';

describe('health and errors', () => {
  let app: NestExpressApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(async () => {
    await app.close();
  });

  it('GET /health answers the platform health contract, without a bus', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body).toEqual({ service: 'ms-annotation', status: 'ok' });
    expect(HealthResponse.omit({ bus: true }).parse(res.body)).toEqual(res.body);
  });

  it('GET /health/ready reports the database as up', async () => {
    const res = await request(app.getHttpServer()).get('/health/ready').expect(200);
    expect(res.body.info).toMatchObject({ database: { status: 'up' } });
  });

  it('unknown routes return problem+json', async () => {
    const res = await request(app.getHttpServer()).get('/nope').expect(404);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body).toMatchObject({ type: 'about:blank', status: 404, instance: '/nope' });
  });
});
