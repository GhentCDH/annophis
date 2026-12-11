import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { type Client, clientFor, tokenFor } from './support/client';
import { createTestApp } from './support/create-test-app';
import { resetDatabase } from './support/database';
import { aSpanAnnotation, OTHER_USER, TEST_USER } from './support/fixtures';

describe('PUT and PATCH /annotations/:id', () => {
  let app: NestExpressApplication;
  let id: string;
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
    id = (await http().post('/annotations').send(aSpanAnnotation({ generator: 'https://id.annophis.example/models/ner/1' })).expect(201)).body.id;
  });

  describe('PUT', () => {
    it('replaces the content, bumps the revision and records who changed it', async () => {
      const res = await http()
        .put(`/annotations/${id}`)
        .set('If-Match', '"1"')
        .set('X-Internal-Token', await tokenFor('other'))
        .send(aSpanAnnotation({ status: 'accepted' }))
        .expect(200);
      expect(res.headers['etag']).toBe('"2"');
      expect(res.body).toMatchObject({ status: 'accepted', revision: 2, creatorId: TEST_USER, modifiedBy: OTHER_USER });
      expect(res.body.generator).toBeUndefined();
    });

    it('requires If-Match (428) and refuses a stale one (412)', async () => {
      await http().put(`/annotations/${id}`).send(aSpanAnnotation()).expect(428);
      const stale = await http().put(`/annotations/${id}`).set('If-Match', '"7"').send(aSpanAnnotation()).expect(412);
      expect(stale.body.currentRevision).toBe(1);
    });

    it('refuses to move an annotation to another project', async () => {
      await http()
        .put(`/annotations/${id}`)
        .set('If-Match', '"1"')
        .send(aSpanAnnotation({ projectUri: 'https://id.annophis.example/projects/other' }))
        .expect(409);
    });
  });

  describe('PATCH (JSON Merge Patch)', () => {
    const patch = (body: object, ifMatch = '"1"') =>
      http().patch(`/annotations/${id}`).set('If-Match', ifMatch).set('Content-Type', 'application/merge-patch+json').send(JSON.stringify(body));

    it('changes only the given fields', async () => {
      const res = await patch({ status: 'accepted', body: { role: 'recipient' } }).expect(200);
      expect(res.body.status).toBe('accepted');
      expect(res.body.body).toEqual({ name: 'Αὐρήλιος Ἰσίδωρος', role: 'recipient' });
      expect(res.body.revision).toBe(2);
    });

    it('removes an optional field when it is set to null', async () => {
      const res = await patch({ generator: null }).expect(200);
      expect(res.body.generator).toBeUndefined();
    });

    it('refuses to change server-owned fields', async () => {
      const res = await patch({ revision: 10 }).expect(422);
      expect(res.body.type).toBe('urn:annophis:problem:validation-failed');
    });

    it('refuses a patch whose result breaks the schema', async () => {
      const res = await patch({ targets: [] }).expect(422);
      expect(res.body.errors).toEqual([expect.objectContaining({ pointer: '/targets' })]);
    });

    it('uses optimistic locking like PUT', async () => {
      await patch({ status: 'accepted' }, '"5"').expect(412);
    });
  });
});
