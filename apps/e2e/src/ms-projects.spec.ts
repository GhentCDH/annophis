import { connect } from '@nats-io/transport-node';
import { expect, test } from '@playwright/test';

import { EntityChangedEvent } from '@annophis/contracts';

import { services } from './services';

const api = services.find((s) => s.name === 'ms-projects')?.url ?? 'http://localhost:6101';
const NATS_URL = process.env['NATS_URL'] ?? 'nats://localhost:6422';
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

test('errors: 400 on bad input, 404 when missing, 422 on an unknown reference', async ({ request }) => {
  const missing = '00000000-0000-4000-8000-000000000000';
  expect((await request.post(`${api}/projects`, { data: { name: '' } })).status()).toBe(400);
  expect((await request.get(`${api}/projects/not-a-uuid`)).status()).toBe(400);
  expect((await request.get(`${api}/projects/${missing}`)).status()).toBe(404);
  expect((await request.delete(`${api}/corpora/${missing}`)).status()).toBe(404);

  const project = await (await request.post(`${api}/projects`, { data: { name: 'e2e errors' } })).json();
  try {
    expect((await request.put(`${api}/projects/${project.id}/corpora/${missing}`)).status()).toBe(422);
  } finally {
    await request.delete(`${api}/projects/${project.id}`);
  }
});

test('a write emits an entity event on the bus', async ({ request }) => {
  const nc = await connect({ servers: NATS_URL });
  try {
    const name = `e2e-event ${Date.now()}`;
    const sub = nc.subscribe('annophis.ms-projects.project.created', { timeout: 10_000 });
    const received = (async () => {
      for await (const m of sub) {
        const event = EntityChangedEvent.parse(m.json());
        if ((event.data as { name?: string }).name === name) return event;
      }
      throw new Error('subscription ended without the event');
    })();

    const created = await request.post(`${api}/projects`, { data: { name } });
    expect(created.status()).toBe(201);
    const { id } = await created.json();
    expect(await received).toMatchObject({ type: 'ms-projects.project.created', source: 'ms-projects', subject: id });

    await request.delete(`${api}/projects/${id}`);
  } finally {
    await nc.close();
  }
});
