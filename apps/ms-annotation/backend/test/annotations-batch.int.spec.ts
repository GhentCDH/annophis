import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { Prisma } from '@ms-annotation/prisma';

import { AnnotationRepository } from '../src/annotations/annotation.repository';

import { type Client, clientFor } from './support/client';
import { createTestApp } from './support/create-test-app';
import { resetDatabase } from './support/database';
import { aRelation, aSpanAnnotation, PROJECT } from './support/fixtures';

const uuid = (n: number) => `0199b0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
type Result = { index: number; status: string; id?: string; revision?: number; problem?: Record<string, unknown> & { errors?: { pointer: string; code: string }[] } };

describe('POST /annotations:batch', () => {
  let app: NestExpressApplication;
  let http: Client;

  const batch = (items: object[]) => http().post('/annotations:batch').send({ items });
  const results = async (items: object[]): Promise<Result[]> => (await batch(items).expect(200)).body.results;
  const statuses = (rs: Result[]) => rs.map((r) => r.status);

  /** item 0 new, item 1 invalid, item 2 same as an existing annotation, item 3 differs from one */
  const mixed = (fixed = false) => [
    aSpanAnnotation({ id: uuid(1) }),
    aSpanAnnotation({ id: uuid(5), status: fixed ? 'accepted' : 'Bad' }),
    aSpanAnnotation({ id: uuid(2) }),
    aSpanAnnotation({ id: uuid(3), status: 'accepted' }),
  ];

  beforeAll(async () => {
    app = await createTestApp();
    http = await clientFor(app);
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    await resetDatabase(app);
    await http().post('/annotations').send(aSpanAnnotation({ id: uuid(2) })).expect(201);
    await http().post('/annotations').send(aSpanAnnotation({ id: uuid(3) })).expect(201);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns one result per item, in order, and commits the valid ones', async () => {
    const rs = await results(mixed());
    expect(statuses(rs)).toEqual(['created', 'failed', 'exists', 'failed']);
    expect(rs.map((r) => r.index)).toEqual([0, 1, 2, 3]);
    expect(rs[0]).toMatchObject({ id: uuid(1), revision: 1 });
    expect(rs[1]?.problem).toMatchObject({ type: 'urn:annophis:problem:validation-failed', status: 422 });
    expect(rs[1]?.problem?.errors).toEqual([expect.objectContaining({ pointer: '/status' })]);
    expect(rs[2]).toMatchObject({ id: uuid(2), revision: 1 });
    expect(rs[3]?.problem).toMatchObject({ type: 'urn:annophis:problem:annotation-exists', currentRevision: 1 });
    await http().get(`/annotations/${uuid(1)}`).expect(200);
    await http().get(`/annotations/${uuid(5)}`).expect(404);
  });

  it('lets an item reference annotations created earlier in the same batch', async () => {
    const rs = await results([aSpanAnnotation({ id: uuid(10) }), aSpanAnnotation({ id: uuid(11) }), aRelation(uuid(10), uuid(11))]);
    expect(statuses(rs)).toEqual(['created', 'created', 'created']);
    const relation = await http().get(`/annotations/${rs[2]?.id}`).expect(200);
    expect(relation.body.refs).toEqual([
      { role: 'from', annotationId: uuid(10) },
      { role: 'to', annotationId: uuid(11) },
    ]);
  });

  it('refuses refs to later items and to items that failed', async () => {
    // 20 exists by the time the relation runs, 21 only comes after it
    const forward = await results([aSpanAnnotation({ id: uuid(20) }), aRelation(uuid(20), uuid(21)), aSpanAnnotation({ id: uuid(21) })]);
    expect(statuses(forward)).toEqual(['created', 'failed', 'created']);
    expect(forward[1]?.problem?.errors).toEqual([expect.objectContaining({ pointer: '/refs/1/annotationId', code: 'ref-not-found' })]);

    const failedEarlier = await results([
      aSpanAnnotation({ id: uuid(30), status: 'Bad' }),
      aSpanAnnotation({ id: uuid(31) }),
      aRelation(uuid(30), uuid(31)),
    ]);
    expect(statuses(failedEarlier)).toEqual(['failed', 'created', 'failed']);
    expect(failedEarlier[2]?.problem?.errors).toEqual([expect.objectContaining({ code: 'ref-not-found' })]);
    await http().get(`/annotations/${uuid(30)}`).expect(404);
  });

  it('is safe to send again after a partial success', async () => {
    await results(mixed());
    const again = await results(mixed(true));
    expect(statuses(again)).toEqual(['exists', 'created', 'exists', 'failed']);
    expect(again[0]).toMatchObject({ id: uuid(1), revision: 1 });
  });

  it('reports a late item with its own index and a pointer relative to the item', async () => {
    const items = Array.from({ length: 25 }, (_, i) => aSpanAnnotation({ body: { n: i === 21 ? 'a\u0000b' : `n${i}` } }));
    const rs = await results(items);
    expect(rs[21]).toMatchObject({ index: 21, status: 'failed' });
    expect(rs[21]?.problem?.errors).toEqual([expect.objectContaining({ pointer: '/body/n' })]);
    expect(statuses(rs).filter((s) => s === 'created')).toHaveLength(24);
  });

  it('fails only the item that hits a unique violation from a concurrent writer', async () => {
    await http().post('/annotations').send(aSpanAnnotation({ id: uuid(40) })).expect(201);
    // the item's D32 pre-check ran before the other writer committed:
    vi.spyOn(app.get(AnnotationRepository), 'findById').mockResolvedValueOnce(null);
    const rs = await results([aSpanAnnotation(), aSpanAnnotation({ id: uuid(40) }), aSpanAnnotation()]);
    expect(statuses(rs)).toEqual(['created', 'exists', 'created']);
  });

  it('fails only the item whose referenced annotation is deleted concurrently', async () => {
    const s1 = (await http().post('/annotations').send(aSpanAnnotation()).expect(201)).body.id;
    const s2 = (await http().post('/annotations').send(aSpanAnnotation()).expect(201)).body.id;
    await http().delete(`/annotations/${s2}`).set('If-Match', '"1"').expect(204);
    // the ref check ran before the delete committed:
    vi.spyOn(app.get(AnnotationRepository), 'findRefTargets').mockResolvedValueOnce([
      { id: s1, project_uri: PROJECT },
      { id: s2, project_uri: PROJECT },
    ]);
    const rs = await results([aSpanAnnotation(), aRelation(s1, s2), aSpanAnnotation()]);
    expect(statuses(rs)).toEqual(['created', 'failed', 'created']);
    expect(rs[1]?.problem?.errors).toEqual([expect.objectContaining({ pointer: '/refs/1/annotationId', code: 'ref-not-found' })]);
  });

  it('explains a concurrent delete like a single create would: refs to earlier items in the batch stay valid', async () => {
    const s2 = (await http().post('/annotations').send(aSpanAnnotation()).expect(201)).body.id;
    await http().delete(`/annotations/${s2}`).set('If-Match', '"1"').expect(204);
    // the ref check ran before the delete committed (it sees A, created earlier in this batch, and s2):
    vi.spyOn(app.get(AnnotationRepository), 'findRefTargets').mockResolvedValueOnce([
      { id: uuid(50), project_uri: PROJECT },
      { id: s2, project_uri: PROJECT },
    ]);
    const rs = await results([aSpanAnnotation({ id: uuid(50) }), aRelation(uuid(50), s2)]);
    expect(statuses(rs)).toEqual(['created', 'failed']);
    expect(rs[1]?.problem?.errors).toEqual([expect.objectContaining({ pointer: '/refs/1/annotationId', code: 'ref-not-found' })]);
  });

  it('answers a deadlock with a retryable 409 for the whole batch, storing nothing', async () => {
    vi.spyOn(app.get(AnnotationRepository), 'insert').mockImplementationOnce(() => {
      throw new Prisma.PrismaClientKnownRequestError('Transaction failed due to a write conflict or a deadlock', {
        code: 'P2034',
        clientVersion: 'test',
      });
    });
    const items = [aSpanAnnotation({ id: uuid(61) }), aSpanAnnotation({ id: uuid(60) })];
    const res = await batch(items).expect(409);
    expect(res.body).toMatchObject({ type: 'urn:annophis:problem:write-conflict', status: 409 });
    await http().get(`/annotations/${uuid(61)}`).expect(404); // the whole batch was rolled back
    // sending it again is safe (D32)
    expect(statuses(await results(items))).toEqual(['created', 'created']);
  });

  it('survives two overlapping batches sent at once in opposite order', async () => {
    const items = Array.from({ length: 300 }, (_, i) => aSpanAnnotation({ id: uuid(1000 + i), body: { n: i } }));
    const responses = await Promise.all([batch(items), batch([...items].reverse())]);
    // each is either done (200) or lost a deadlock and was rolled back (409 write-conflict); never a 500
    for (const res of responses) {
      expect([200, 409]).toContain(res.status);
      if (res.status === 409) expect(res.body.type).toBe('urn:annophis:problem:write-conflict');
      else expect((res.body.results as Result[]).every((r) => r.status === 'created' || r.status === 'exists')).toBe(true);
    }
    expect(responses.some((res) => res.status === 200)).toBe(true);
    // a retry of the batch finds everything stored, once
    const retry = await results(items);
    expect(retry.every((r) => r.status === 'exists')).toBe(true);
  });

  it('accepts 1000 items and refuses 1001 with 413', async () => {
    const thousand = Array.from({ length: 1000 }, (_, i) => aSpanAnnotation({ body: { n: i } }));
    const rs = await results(thousand);
    expect(statuses(rs).every((s) => s === 'created')).toBe(true);
    const res = await batch([...thousand, aSpanAnnotation()]).expect(413);
    expect(res.body.type).toBe('urn:annophis:problem:too-many-items');
  });

  it('refuses an empty batch and requests without credentials', async () => {
    await batch([]).expect(422);
    await request(app.getHttpServer()).post('/annotations:batch').send({ items: [aSpanAnnotation()] }).expect(401);
  });
});

