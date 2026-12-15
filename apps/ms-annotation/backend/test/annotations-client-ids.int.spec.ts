import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { Prisma } from '@ms-annotation/prisma';

import { AnnotationRepository } from '../src/annotations/annotation.repository';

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

  describe('racing a delete of the same id (D32: ids are never reused)', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('refuses the create when the delete commits between its checks and its insert', async () => {
      await http().post('/annotations').send(aSpanAnnotation({ id: ID })).expect(201);
      await http().delete(`/annotations/${ID}`).set('If-Match', '"1"').expect(204);
      // The create's tombstone pre-check ran before the delete committed:
      vi.spyOn(app.get(AnnotationRepository), 'isTombstoned').mockResolvedValueOnce(false);
      const res = await http().post('/annotations').send(aSpanAnnotation({ id: ID })).expect(409);
      expect(res.body.type).toBe('urn:annophis:problem:annotation-id-deleted');
    });

    it('answers 409, not 500, when the row it collided with is deleted before the re-check', async () => {
      await http().post('/annotations').send(aSpanAnnotation({ id: ID })).expect(201);
      await http().delete(`/annotations/${ID}`).set('If-Match', '"1"').expect(204);
      const repository = app.get(AnnotationRepository);
      // pre-check and re-check both ran before the delete committed; the insert hit the not-yet-deleted row
      vi.spyOn(repository, 'isTombstoned').mockResolvedValueOnce(false).mockResolvedValueOnce(false);
      vi.spyOn(repository, 'insert').mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'test' }),
      );
      const res = await http().post('/annotations').send(aSpanAnnotation({ id: ID })).expect(409);
      expect(res.body.type).toBe('urn:annophis:problem:annotation-id-deleted');
    });
  });

  it('handles two simultaneous creates with the same id: one 201, one 200', async () => {
    const [a, b] = await Promise.all([
      http().post('/annotations').send(aSpanAnnotation({ id: ID })),
      http().post('/annotations').send(aSpanAnnotation({ id: ID })),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
  });
});
