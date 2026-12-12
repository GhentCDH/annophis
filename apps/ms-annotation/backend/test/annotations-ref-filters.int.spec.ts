import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { type Client, clientFor } from './support/client';
import { createTestApp } from './support/create-test-app';
import { resetDatabase } from './support/database';
import { aChain, aRelation, aSpanAnnotation, TEXT, TEXT_V3 } from './support/fixtures';

const OTHER_TEXT = 'https://id.annophis.example/texts/p-oxy-999/versions/1';

describe('GET /annotations by ref and refTarget', () => {
  let app: NestExpressApplication;
  let http: Client;
  let ids: Record<'x' | 'y' | 'w' | 'r1' | 'r2' | 'c', string>;

  const create = async (body: object): Promise<string> => (await http().post('/annotations').send(body).expect(201)).body.id;
  const listIds = async (query: Record<string, string>) =>
    ((await http().get('/annotations').query(query).expect(200)).body.items as { id: string }[]).map((a) => a.id);

  beforeAll(async () => {
    app = await createTestApp();
    http = await clientFor(app);
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    await resetDatabase(app);
    // x and y on TEXT_V3 (documentUri TEXT); w on another text
    const x = await create(aSpanAnnotation({ body: { n: 'x' } }));
    const y = await create(aSpanAnnotation({ body: { n: 'y' } }));
    const w = await create(
      aSpanAnnotation({ body: { n: 'w' }, targets: [{ source: OTHER_TEXT, selectors: [{ type: 'TextPositionSelector', start: 0, end: 1 }] }] }),
    );
    const r1 = await create(aRelation(x, y));
    const r2 = await create(aRelation(x, w));
    const c = await create(aChain([y, x]));
    ids = { x, y, w, r1, r2, c };
  });

  it('lists the relations and chains that point at an annotation', async () => {
    expect(await listIds({ ref: ids.x })).toEqual([ids.r1, ids.r2, ids.c].sort());
  });

  it('finds the chains an annotation belongs to, with their members in order', async () => {
    const res = await http().get('/annotations').query({ ref: ids.x, kind: 'chain' }).expect(200);
    expect(res.body.items.map((a: { id: string }) => a.id)).toEqual([ids.c]);
    expect(res.body.items[0].refs).toEqual([
      { role: 'member', annotationId: ids.y },
      { role: 'member', annotationId: ids.x },
    ]);
  });

  it('lists the relations and chains on a text once each, by versioned or unversioned URI', async () => {
    const onText = [ids.r1, ids.r2, ids.c].sort();
    expect(await listIds({ refTarget: TEXT_V3 })).toEqual(onText);
    expect(await listIds({ refTarget: TEXT })).toEqual(onText);
    expect(await listIds({ refTarget: OTHER_TEXT })).toEqual([ids.r2]);
  });

  it('accepts ref or refTarget as the main filter, and validates them', async () => {
    const missing = await http().get('/annotations').query({ kind: 'relation' }).expect(400);
    expect(missing.body.type).toBe('urn:annophis:problem:missing-filter');
    const bad = await http().get('/annotations').query({ ref: 'not-a-uuid' }).expect(400);
    expect(bad.body.type).toBe('urn:annophis:problem:invalid-parameters');
  });
});
