import { expect, test } from '@playwright/test';

import { services, stackServiceNames } from './services';

test.describe('service health', () => {
  for (const { name, url } of services) {
    test(`${name} is up and connected to the bus`, async ({ request }) => {
      const res = await request.get(`${url}/health`);
      expect(res.ok()).toBe(true);
      expect(await res.json()).toEqual({ service: name, status: 'ok', bus: true });
    });
  }
});

test('the gateway reports the whole stack healthy', async ({ request }) => {
  const res = await request.get('/health/services');
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.status).toBe('ok');
  expect(body.services.map((s: { service: string }) => s.service).sort()).toEqual([...stackServiceNames].sort());
});
