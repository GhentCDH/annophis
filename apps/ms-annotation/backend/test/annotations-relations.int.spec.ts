import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { AnnotationRepository } from '../src/annotations/annotation.repository';

import { type Client, clientFor } from './support/client';
import { createTestApp } from './support/create-test-app';
import { resetDatabase } from './support/database';
import { aChain, aRelation, aSpanAnnotation, PROJECT } from './support/fixtures';

describe('relations and chains', () => {
  let app: NestExpressApplication;
  let http: Client;
  let x: string;
  let y: string;
  let z: string;

  const create = async (body: object) => (await http().post('/annotations').send(body).expect(201)).body;

  beforeAll(async () => {
    app = await createTestApp();
    http = await clientFor(app);
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    await resetDatabase(app);
    x = (await create(aSpanAnnotation({ body: { n: 'x' } }))).id;
    y = (await create(aSpanAnnotation({ body: { n: 'y' } }))).id;
    z = (await create(aSpanAnnotation({ body: { n: 'z' } }))).id;
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('creates a relation between two spans and reads it back with its refs', async () => {
    const created = await create(aRelation(x, y));
    expect(created.refs).toEqual([
      { role: 'from', annotationId: x },
      { role: 'to', annotationId: y },
    ]);
    expect(created.targets).toEqual([]);
    expect((await http().get(`/annotations/${created.id}`).expect(200)).body).toEqual(created);
  });

  it('creates a chain and returns its members in the order sent', async () => {
    const created = await create(aChain([z, x, y]));
    expect(created.refs.map((ref: { annotationId: string }) => ref.annotationId)).toEqual([z, x, y]);
  });

  it('accepts ref ids in upper case and stores them in lower case', async () => {
    const created = await create(aRelation(x.toUpperCase(), y.toUpperCase()));
    expect(created.refs).toEqual([
      { role: 'from', annotationId: x },
      { role: 'to', annotationId: y },
    ]);
  });

  it('rejects a self reference also when the path id is in upper case', async () => {
    const chain = await create(aChain([x, y]));
    const res = await http()
      .put(`/annotations/${chain.id.toUpperCase()}`)
      .set('If-Match', '"1"')
      .send(aChain([x, chain.id]))
      .expect(422);
    expect(res.body.errors).toEqual([expect.objectContaining({ code: 'ref-self' })]);
  });

  it('treats a retry with the same ids in upper case as the same content', async () => {
    const id = '0199b0a0-0000-7000-8000-0000000000bb';
    await http().post('/annotations').send(aRelation(x, y, { id })).expect(201);
    const retry = await http()
      .post('/annotations')
      .send(aRelation(x.toUpperCase(), y.toUpperCase(), { id: id.toUpperCase() }))
      .expect(200);
    expect(retry.body).toMatchObject({ id, revision: 1 });
  });

  it('rejects a ref to an unknown annotation with a 422 pointing at it', async () => {
    const res = await http().post('/annotations').send(aRelation(x, '0199b0a0-0000-7000-8000-000000000099')).expect(422);
    expect(res.body).toMatchObject({
      type: 'urn:annophis:problem:validation-failed',
      errors: [expect.objectContaining({ pointer: '/refs/1/annotationId', code: 'ref-not-found' })],
    });
  });

  it('rejects a ref to a deleted annotation', async () => {
    await http().delete(`/annotations/${y}`).set('If-Match', '"1"').expect(204);
    const res = await http().post('/annotations').send(aRelation(x, y)).expect(422);
    expect(res.body.errors).toEqual([expect.objectContaining({ code: 'ref-not-found' })]);
  });

  it('rejects a ref to an annotation in another project', async () => {
    const other = (await create(aSpanAnnotation({ projectUri: 'https://id.annophis.example/projects/other' }))).id;
    const res = await http().post('/annotations').send(aRelation(x, other)).expect(422);
    expect(res.body.errors).toEqual([expect.objectContaining({ pointer: '/refs/1/annotationId', code: 'ref-other-project' })]);
  });

  it('rejects a chain that lists itself', async () => {
    const chain = await create(aChain([x, y]));
    const res = await http()
      .put(`/annotations/${chain.id}`)
      .set('If-Match', '"1"')
      .send(aChain([x, chain.id]))
      .expect(422);
    expect(res.body.errors).toEqual([expect.objectContaining({ pointer: '/refs/1/annotationId', code: 'ref-self' })]);
  });

  it('treats a retried relation with from and to swapped as the same content', async () => {
    const id = '0199b0a0-0000-7000-8000-0000000000aa';
    await http().post('/annotations').send(aRelation(x, y, { id })).expect(201);
    const swapped = aRelation(x, y, { id });
    const retry = await http()
      .post('/annotations')
      .send({ ...swapped, refs: [...swapped.refs].reverse() })
      .expect(200);
    expect(retry.body.revision).toBe(1);
  });

  it('replaces targets and refs when PATCH changes the kind', async () => {
    const res = await http()
      .patch(`/annotations/${x}`)
      .set('If-Match', '"1"')
      .set('Content-Type', 'application/merge-patch+json')
      .send(JSON.stringify({ kind: 'relation', targets: [], refs: aRelation(y, z).refs }))
      .expect(200);
    expect(res.body).toMatchObject({ kind: 'relation', targets: [], refs: aRelation(y, z).refs });
    const chain = await http()
      .patch(`/annotations/${x}`)
      .set('If-Match', '"2"')
      .set('Content-Type', 'application/merge-patch+json')
      .send(JSON.stringify({ kind: 'chain' }))
      .expect(422);
    expect(chain.body.errors).toEqual([expect.objectContaining({ pointer: '/refs' })]);
  });

  it('answers 422, not 500, when a referenced annotation is deleted between the check and the insert', async () => {
    await http().delete(`/annotations/${y}`).set('If-Match', '"1"').expect(204);
    // The ref check ran before the delete committed:
    vi.spyOn(app.get(AnnotationRepository), 'findRefTargets').mockResolvedValueOnce([
      { id: x, project_uri: PROJECT },
      { id: y, project_uri: PROJECT },
    ]);
    const res = await http().post('/annotations').send(aRelation(x, y)).expect(422);
    expect(res.body.errors).toEqual([expect.objectContaining({ pointer: '/refs/1/annotationId', code: 'ref-not-found' })]);
  });

  describe('deleting a referenced annotation (D29)', () => {
    it('refuses with 409 and lists what references it', async () => {
      const relation = await create(aRelation(x, y));
      const res = await http().delete(`/annotations/${x}`).set('If-Match', '"1"').expect(409);
      expect(res.body).toMatchObject({ type: 'urn:annophis:problem:annotation-referenced', referencedBy: [relation.id] });
      await http().get(`/annotations/${x}`).expect(200);
    });

    it('allows it once the relation is deleted first', async () => {
      const relation = await create(aRelation(x, y));
      await http().delete(`/annotations/${relation.id}`).set('If-Match', '"1"').expect(204);
      await http().delete(`/annotations/${x}`).set('If-Match', '"1"').expect(204);
    });

    it('refuses deleting a chain member, naming the chain', async () => {
      const chain = await create(aChain([y, z]));
      const res = await http().delete(`/annotations/${z}`).set('If-Match', '"1"').expect(409);
      expect(res.body.referencedBy).toEqual([chain.id]);
    });

    it('answers 409, not 500, when a ref is added between the check and the delete', async () => {
      const relation = await create(aRelation(x, y));
      // The reference check ran before the relation committed:
      vi.spyOn(app.get(AnnotationRepository), 'findReferencedBy').mockResolvedValueOnce([]);
      const res = await http().delete(`/annotations/${x}`).set('If-Match', '"1"').expect(409);
      expect(res.body).toMatchObject({ type: 'urn:annophis:problem:annotation-referenced', referencedBy: [relation.id] });
    });
  });
});
