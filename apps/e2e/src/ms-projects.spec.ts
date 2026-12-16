import { expect, test } from '@playwright/test';

// through the gateway (baseURL), the only entry point
const api = '/ms-projects';
const urn = `urn:cts:greekLit:tlg0012.tlg001.e2e-${Date.now()}`;

test('projects, corpora, texts, users and members', async ({ request }) => {
  const project = await (await request.post(`${api}/projects`, { data: { name: 'e2e project' } })).json();
  const corpus = await (await request.post(`${api}/corpora`, { data: { name: 'e2e corpus' } })).json();
  const user = await (await request.post(`${api}/users`, { data: { displayName: 'e2e user' } })).json();

  try {
    // a corpus link is idempotent
    expect((await request.put(`${api}/projects/${project.id}/corpora/${corpus.id}`)).status()).toBe(200);
    expect((await request.put(`${api}/projects/${project.id}/corpora/${corpus.id}`)).status()).toBe(200);
    const corpora = await (await request.get(`${api}/projects/${project.id}/corpora`)).json();
    expect(corpora).toMatchObject({ total: 1, items: [{ id: corpus.id }] });

    // a text is unique per corpus
    expect((await request.post(`${api}/corpora/${corpus.id}/texts`, { data: { externalId: urn } })).status()).toBe(201);
    expect((await request.post(`${api}/corpora/${corpus.id}/texts`, { data: { externalId: urn } })).status()).toBe(409);
    expect((await request.delete(`${api}/corpora/${corpus.id}/texts/${encodeURIComponent(urn)}`)).status()).toBe(204);

    // PUT member adds, then changes the role
    const member = `${api}/projects/${project.id}/members/${user.id}`;
    expect(await (await request.put(member, { data: { role: 'viewer' } })).json()).toMatchObject({ role: 'viewer' });
    expect(await (await request.put(member, { data: { role: 'editor' } })).json()).toMatchObject({ role: 'editor' });
  } finally {
    await request.delete(`${api}/projects/${project.id}`);
    await request.delete(`${api}/corpora/${corpus.id}`);
    await request.delete(`${api}/users/${user.id}`);
  }
});

test('errors are problem documents: 422 bad body, 400 bad parameter, 404 missing, 422 unknown reference', async ({
  request,
}) => {
  const missing = '00000000-0000-4000-8000-000000000000';

  const badBody = await request.post(`${api}/projects`, { data: { name: '' } });
  expect(badBody.status()).toBe(422);
  expect(badBody.headers()['content-type']).toMatch(/^application\/problem\+json/);
  expect(await badBody.json()).toMatchObject({
    type: 'urn:annophis:problem:validation-failed',
    errors: [{ pointer: '/name' }],
  });

  const badParam = await request.get(`${api}/projects/not-a-uuid`);
  expect(badParam.status()).toBe(400);
  expect(await badParam.json()).toMatchObject({ type: 'urn:annophis:problem:invalid-parameters' });

  expect((await request.get(`${api}/projects/${missing}`)).status()).toBe(404);
  expect((await request.delete(`${api}/corpora/${missing}`)).status()).toBe(404);

  const project = await (await request.post(`${api}/projects`, { data: { name: 'e2e errors' } })).json();
  try {
    expect((await request.put(`${api}/projects/${project.id}/corpora/${missing}`)).status()).toBe(422);
  } finally {
    await request.delete(`${api}/projects/${project.id}`);
  }
});
