import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { type Client, clientFor } from './support/client';
import { createTestApp } from './support/create-test-app';
import { resetDatabase } from './support/database';
import { aSpanAnnotation } from './support/fixtures';

const ID = '0199b0a0-0000-7000-8000-000000000001';

describe('DELETE /annotations/:id', () => {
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
    await http().post('/annotations').send(aSpanAnnotation({ id: ID })).expect(201);
  });

  it('deletes with the current ETag; afterwards GET returns 410', async () => {
    await http().delete(`/annotations/${ID}`).set('If-Match', '"1"').expect(204);
    const gone = await http().get(`/annotations/${ID}`).expect(410);
    expect(gone.body.type).toBe('urn:annophis:problem:annotation-deleted');
  });

  it('requires If-Match and the current revision', async () => {
    await http().delete(`/annotations/${ID}`).expect(428);
    await http().delete(`/annotations/${ID}`).set('If-Match', '"2"').expect(412);
    await http().get(`/annotations/${ID}`).expect(200);
  });

  it('never reuses the id of a deleted annotation', async () => {
    await http().delete(`/annotations/${ID}`).set('If-Match', '"1"').expect(204);
    const res = await http().post('/annotations').send(aSpanAnnotation({ id: ID })).expect(409);
    expect(res.body.type).toBe('urn:annophis:problem:annotation-id-deleted');
  });

  it('returns 410 when deleting twice and 404 for unknown ids', async () => {
    await http().delete(`/annotations/${ID}`).set('If-Match', '"1"').expect(204);
    await http().delete(`/annotations/${ID}`).set('If-Match', '"1"').expect(410);
    await http().delete('/annotations/0199b0a0-0000-7000-8000-000000000099').set('If-Match', '"1"').expect(404);
  });
});
