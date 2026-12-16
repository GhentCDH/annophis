import 'reflect-metadata';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { AnnophisServiceModule } from './annophis-service.module';

describe('AnnophisServiceModule (no message bus)', () => {
  let app: INestApplication;
  let url: string;

  beforeAll(async () => {
    delete process.env['NATS_URL'];
    const moduleRef = await Test.createTestingModule({
      imports: [AnnophisServiceModule.forRoot({ service: 'svc-test' })],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0);
    url = await app.getUrl();
  });

  afterAll(async () => {
    await app?.close();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('GET /health reports the service without a bus flag', async () => {
    const res = await fetch(`${url}/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ service: 'svc-test', status: 'ok' });
  });

  it('GET /hello echoes the caller (null when auth is off)', async () => {
    vi.stubEnv('SERVICE_AUTH', 'off');
    const res = await fetch(`${url}/hello`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ service: 'svc-test', caller: null });
  });

  it('GET /hello without credentials is a 401 problem document', async () => {
    vi.stubEnv('SERVICE_AUTH', 'on');
    const res = await fetch(`${url}/hello`);
    expect(res.status).toBe(401);
    expect(res.headers.get('content-type')).toMatch(/^application\/problem\+json/);
    expect(await res.json()).toMatchObject({ type: 'about:blank', status: 401, instance: '/hello' });
  });

  it('GET /hello with an API key echoes a service caller', async () => {
    vi.stubEnv('SERVICE_AUTH', 'on');
    vi.stubEnv('SERVICE_API_KEYS', 'k1');
    const res = await fetch(`${url}/hello`, { headers: { 'x-api-key': 'k1' } });
    expect(await res.json()).toEqual({ service: 'svc-test', caller: { type: 'service' } });
  });

  it('forRoot() without a service name throws', () => {
    vi.stubEnv('SERVICE_NAME', '');
    expect(() => AnnophisServiceModule.forRoot()).toThrow(/SERVICE_NAME/);
  });
});
