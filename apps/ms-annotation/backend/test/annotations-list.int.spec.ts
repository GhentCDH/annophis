import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { type Client, clientFor } from './support/client';
import { createTestApp } from './support/create-test-app';
import { resetDatabase } from './support/database';
import { aSpanAnnotation, PROJECT, TEXT, TEXT_V3 } from './support/fixtures';

describe('GET /annotations', () => {
  let app: NestExpressApplication;
  let http: Client;

  beforeAll(async () => {
    app = await createTestApp();
    http = await clientFor(app);
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    await resetDatabase(app);
    for (let i = 0; i < 5; i++) {
      await http().post('/annotations').send(aSpanAnnotation({ body: { n: i } })).expect(201);
    }
    await http()
      .post('/annotations')
      .send(aSpanAnnotation({ projectUri: 'https://id.annophis.example/projects/other', originUri: 'urn:annophis:run:42' }))
      .expect(201);
  });

  it('requires at least one main filter', async () => {
    const res = await http().get('/annotations').expect(400);
    expect(res.body.type).toBe('urn:annophis:problem:missing-filter');
  });

  it('filters by project', async () => {
    const res = await http().get('/annotations').query({ project: PROJECT }).expect(200);
    expect(res.body.items).toHaveLength(5);
    expect(res.body.nextCursor).toBeNull();
  });

  it('filters by target, versioned or not', async () => {
    expect((await http().get('/annotations').query({ target: TEXT_V3 })).body.items).toHaveLength(6);
    expect((await http().get('/annotations').query({ target: TEXT })).body.items).toHaveLength(6);
  });

  it('filters by origin and by schema prefix', async () => {
    expect((await http().get('/annotations').query({ origin: 'urn:annophis:run:42' })).body.items).toHaveLength(1);
    const prefix = await http()
      .get('/annotations')
      .query({ schema: 'https://id.annophis.example/layers/person-mention/', schemaPrefix: 'true' });
    expect(prefix.body.items).toHaveLength(6);
  });

  it('treats _ and % in a schema prefix literally, not as wildcards', async () => {
    const layers = 'https://id.annophis.example/layers';
    await http().post('/annotations').send(aSpanAnnotation({ schemaUri: `${layers}/a_b/1` })).expect(201);
    await http().post('/annotations').send(aSpanAnnotation({ schemaUri: `${layers}/aXb/1` })).expect(201);
    const underscore = await http().get('/annotations').query({ schema: `${layers}/a_b/`, schemaPrefix: 'true' }).expect(200);
    expect(underscore.body.items.map((a: { schemaUri: string }) => a.schemaUri)).toEqual([`${layers}/a_b/1`]);
    const percent = await http().get('/annotations').query({ schema: `${layers}/a%`, schemaPrefix: 'true' }).expect(200);
    expect(percent.body.items).toEqual([]);
  });

  it('pages through results with the cursor, without repeats', async () => {
    const first = await http().get('/annotations').query({ project: PROJECT, limit: 2 }).expect(200);
    expect(first.body.items).toHaveLength(2);
    const second = await http().get('/annotations').query({ project: PROJECT, limit: 2, cursor: first.body.nextCursor }).expect(200);
    const third = await http().get('/annotations').query({ project: PROJECT, limit: 2, cursor: second.body.nextCursor }).expect(200);
    const ids = [...first.body.items, ...second.body.items, ...third.body.items].map((a: { id: string }) => a.id);
    expect(new Set(ids).size).toBe(5);
    expect(third.body.nextCursor).toBeNull();
  });

  it('reports malformed query parameters as 400 invalid-parameters', async () => {
    const limit = await http().get('/annotations').query({ project: PROJECT, limit: 'abc' }).expect(400);
    expect(limit.body).toMatchObject({
      type: 'urn:annophis:problem:invalid-parameters',
      errors: [expect.objectContaining({ parameter: 'limit' })],
    });
    await http().get('/annotations').query({ project: 'not-a-uri' }).expect(400);
  });

  it('rejects a garbled cursor with 400', async () => {
    const res = await http().get('/annotations').query({ project: PROJECT, cursor: 'garbage' }).expect(400);
    expect(res.body.type).toBe('urn:annophis:problem:invalid-cursor');
  });
});
