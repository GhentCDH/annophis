import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type Client, clientFor } from '../support/client';
import { createTestApp } from '../support/create-test-app';
import { resetDatabase } from '../support/database';
import { aRelation, aSpanAnnotation } from '../support/fixtures';

/** Design §8: "a batch of 1000 annotations". The printed timings are the deliverable; budgets catch regressions. */
const BUDGET_MS = { thousandNew: 10_000, thousandAgain: 10_000, spansAndRelations: 15_000 };
const uuid = (n: number) => `0199b0a0-0000-7000-9000-${String(n).padStart(12, '0')}`;

describe('batch load check', () => {
  let app: NestExpressApplication;
  let http: Client;
  const timings: Record<string, number> = {};

  const timedBatch = async (name: string, items: object[]) => {
    const start = performance.now();
    const res = await http().post('/annotations:batch').send({ items }).expect(200);
    timings[name] = Math.round(performance.now() - start);
    return res.body.results as { status: string }[];
  };

  beforeAll(async () => {
    app = await createTestApp();
    http = await clientFor(app);
    await resetDatabase(app);
  });
  afterAll(async () => {
    console.table(timings);
    await app.close();
  });

  const thousand = Array.from({ length: 1000 }, (_, i) => aSpanAnnotation({ id: uuid(i), body: { n: i } }));

  it(`creates 1000 annotations within ${BUDGET_MS.thousandNew} ms`, async () => {
    await timedBatch('warm-up (10 items)', thousand.slice(0, 10).map((a, i) => ({ ...a, id: uuid(100_000 + i) })));
    const results = await timedBatch('1000 new spans', thousand);
    expect(results.every((r) => r.status === 'created')).toBe(true);
    expect(timings['1000 new spans']).toBeLessThan(BUDGET_MS.thousandNew);
  });

  it(`re-sends the same 1000 within ${BUDGET_MS.thousandAgain} ms (all exists)`, async () => {
    const results = await timedBatch('the same 1000 again (exists)', thousand);
    expect(results.every((r) => r.status === 'exists')).toBe(true);
    expect(timings['the same 1000 again (exists)']).toBeLessThan(BUDGET_MS.thousandAgain);
  });

  it(`creates 500 spans and 500 relations between them within ${BUDGET_MS.spansAndRelations} ms`, async () => {
    const spans = Array.from({ length: 500 }, (_, i) => aSpanAnnotation({ id: uuid(10_000 + i), body: { n: i } }));
    const relations = Array.from({ length: 500 }, (_, i) => aRelation(uuid(10_000 + i), uuid(10_000 + ((i + 1) % 500))));
    const results = await timedBatch('500 spans + 500 relations', [...spans, ...relations]);
    expect(results.every((r) => r.status === 'created')).toBe(true);
    expect(timings['500 spans + 500 relations']).toBeLessThan(BUDGET_MS.spansAndRelations);
  });
});
