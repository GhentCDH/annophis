import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { signInternalToken } from '@annophis/service-auth';

import { type Client, clientFor, TEST_API_KEY, tokenFor } from './support/client';
import { createTestApp } from './support/create-test-app';
import { resetDatabase } from './support/database';
import { aSpanAnnotation, OTHER_USER, TEST_USER } from './support/fixtures';

describe('POST /annotations and GET /annotations/:id', () => {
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

  it('creates an annotation: 201, Location, ETag and the stored representation', async () => {
    const res = await http().post('/annotations').send(aSpanAnnotation()).expect(201);
    // relative reference: resolves correctly both directly and behind the gateway's /api/ms-annotation prefix
    expect(res.headers['location']).toBe(`annotations/${res.body.id}`);
    expect(res.headers['etag']).toBe('"1"');
    expect(res.body).toMatchObject({ ...aSpanAnnotation(), revision: 1, creatorId: TEST_USER, modifiedBy: TEST_USER });
  });

  it('takes the acting user from the gateway token', async () => {
    const res = await request(app.getHttpServer())
      .post('/annotations')
      .set('X-Internal-Token', await tokenFor('other'))
      .send(aSpanAnnotation())
      .expect(201);
    expect(res.body.creatorId).toBe(OTHER_USER);
  });

  it('records a service caller (API key) as SERVICE_CALLER_URI', async () => {
    const res = await request(app.getHttpServer()).post('/annotations').set('X-Api-Key', TEST_API_KEY).send(aSpanAnnotation()).expect(201);
    expect(res.body.creatorId).toBe('urn:annophis:service:unknown');
  });

  it('rejects requests without valid credentials with a 401 problem', async () => {
    const anonymous = await request(app.getHttpServer()).get('/annotations/0199b0a0-0000-7000-8000-000000000001').expect(401);
    expect(anonymous.headers['content-type']).toMatch(/^application\/problem\+json/);
    await request(app.getHttpServer()).post('/annotations').set('X-Api-Key', 'wrong').send(aSpanAnnotation()).expect(401);
    const foreign = await signInternalToken({ id: 'test', roles: [] }, 'ms-projects', process.env['INTERNAL_JWT_SECRET'] ?? '', '1h');
    await request(app.getHttpServer()).post('/annotations').set('X-Internal-Token', foreign).send(aSpanAnnotation()).expect(401);
  });

  it('rejects NUL characters and unpaired surrogates with a 422 problem, not a 500', async () => {
    const nulInBody = await http().post('/annotations').send(aSpanAnnotation({ body: { name: 'a\u0000b' } })).expect(422);
    expect(nulInBody.body.errors).toEqual([expect.objectContaining({ pointer: '/body/name' })]);
    await http().post('/annotations').send(aSpanAnnotation({ body: { ['k\u0000']: 1 } })).expect(422);
    await http().post('/annotations').send(aSpanAnnotation({ body: { name: '\ud800' } })).expect(422);
    const target = { ...aSpanAnnotation().targets[0], coveredText: 'x\u0000' };
    await http().post('/annotations').send(aSpanAnnotation({ targets: [target] })).expect(422);
    await http().get('/annotations').query({ project: 'https://p.example/\u0000' }).expect(400); // a query parameter: 400 (Task 2.1)
  });

  it('rejects a body that breaks the base schema with a 422 problem', async () => {
    const res = await http()
      .post('/annotations')
      .send(aSpanAnnotation({ status: 'Accepted' }))
      .expect(422);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body.errors).toEqual([expect.objectContaining({ pointer: '/status' })]);
  });

  it('rejects malformed JSON with a 400 problem', async () => {
    await http().post('/annotations').set('Content-Type', 'application/json').send('{"kind":').expect(400);
  });

  it('reads an annotation back with its ETag, Greek text round-tripping exactly', async () => {
    const created = await http().post('/annotations').send(aSpanAnnotation()).expect(201);
    const res = await http().get(`/annotations/${created.body.id}`).expect(200);
    expect(res.headers['etag']).toBe('"1"');
    expect(res.body).toEqual(created.body);
    expect(res.body.targets[0].coveredText).toBe('Αὐρήλιος Ἰσίδωρος');
    expect(res.body.targets[0].selectors[1].exact).toBe('Αὐρήλιος Ἰσίδωρος');
  });

  it('returns 404 for an unknown id and 400 for a malformed one', async () => {
    const missing = await http().get('/annotations/0199b0a0-0000-7000-8000-000000000099').expect(404);
    expect(missing.body.type).toBe('urn:annophis:problem:annotation-not-found');
    const malformed = await http().get('/annotations/not-a-uuid').expect(400);
    expect(malformed.body).toMatchObject({
      type: 'urn:annophis:problem:invalid-parameters',
      errors: [expect.objectContaining({ parameter: 'id' })],
    });
  });
});

