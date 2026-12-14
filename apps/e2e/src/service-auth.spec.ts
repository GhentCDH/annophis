import { expect, test } from '@playwright/test';

import { apiKeyHeaders, services } from './services';

const msProjects = services.find((s) => s.name === 'ms-projects')?.url ?? 'http://localhost:6101';

test.describe('services only accept other services (ServiceAuthGuard)', () => {
  test('a direct call without an API key is refused', async ({ request }) => {
    expect((await request.get(`${msProjects}/projects`)).status()).toBe(401);
  });

  test('a direct call with an unknown API key is refused', async ({ request }) => {
    expect((await request.get(`${msProjects}/projects`, { headers: { 'X-Api-Key': 'nope' } })).status()).toBe(401);
  });

  test('a direct call with a service API key is accepted', async ({ request }) => {
    expect((await request.get(`${msProjects}/projects`, { headers: apiKeyHeaders })).status()).toBe(200);
  });

  test('through the gateway, a client needs no key', async ({ request }) => {
    expect((await request.get('/ms-projects/projects')).status()).toBe(200);
  });

  test('/health stays public', async ({ request }) => {
    expect((await request.get(`${msProjects}/health`)).status()).toBe(200);
  });
});
