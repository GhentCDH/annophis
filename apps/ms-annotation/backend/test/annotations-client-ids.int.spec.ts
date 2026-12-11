import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { type Client, clientFor } from './support/client';
import { createTestApp } from './support/create-test-app';
import { resetDatabase } from './support/database';
import { aSpanAnnotation } from './support/fixtures';

const ID = '0199b0a0-0000-7000-8000-000000000001';

describe('client-supplied ids (D32)', () => {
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
  });

  it('creates with the given id', async () => {
    const res = await http().post('/annotations').send(aSpanAnnotation({ id: ID })).expect(201);
    expect(res.body.id).toBe(ID);
  });

  it('treats a retry with the same content as success, without a new revision', async () => {
    await http().post('/annotations').send(aSpanAnnotation({ id: ID })).expect(201);
    const retry = await http().post('/annotations').send(aSpanAnnotation({ id: ID })).expect(200);
    expect(retry.body.revision).toBe(1);
    expect(retry.headers['location']).toBeUndefined();
  });

  it('ignores key order when comparing content', async () => {
    await http().post('/annotations').send(aSpanAnnotation({ id: ID, body: { a: 1, b: { c: 2, d: 3 } } })).expect(201);
    await http().post('/annotations').send(aSpanAnnotation({ id: ID, body: { b: { d: 3, c: 2 }, a: 1 } })).expect(200);
  });

  it('refuses different content with 409 and the current revision', async () => {
    await http().post('/annotations').send(aSpanAnnotation({ id: ID })).expect(201);
    const res = await http().post('/annotations').send(aSpanAnnotation({ id: ID, status: 'accepted' })).expect(409);
    expect(res.body).toMatchObject({ type: 'urn:annophis:problem:annotation-exists', currentRevision: 1 });
  });

  it('handles two simultaneous creates with the same id: one 201, one 200', async () => {
    const [a, b] = await Promise.all([
      http().post('/annotations').send(aSpanAnnotation({ id: ID })),
      http().post('/annotations').send(aSpanAnnotation({ id: ID })),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
  });
});
