import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../../src/prisma/prisma.service';
import { type Client, clientFor } from '../support/client';
import { createTestApp } from '../support/create-test-app';
import { resetDatabase } from '../support/database';
import { PROJECT } from '../support/fixtures';

/**
 * Design §8, relations load check: the editor's "open a document" read for relations, and the reverse
 * lookups, on a seeded database. The printed timings are the deliverable; the budgets catch regressions.
 */
const DOC = 'https://id.annophis.example/texts/load-d/versions/1';
const INDEX = 'annotation_ref_ref_annotation_id_role_idx';
const BUDGET_MS = { documentRead: 3000, refLookup: 100, chainLookup: 100 };

const SPANS_ON_DOC = 5000;
const RELATIONS_ON_DOC = 2000;
const CHAINS_ON_DOC = 100;
const CHAIN_LENGTH = 5;
const OTHER_DOCS = 200;
const SPANS_ELSEWHERE = 20_000;
const RELATIONS_ELSEWHERE = 5000;

const timings: Record<string, number> = {};
const timed = async <T>(name: string, fn: () => Promise<T>): Promise<T> => {
  const start = performance.now();
  const result = await fn();
  timings[name] = Math.round(performance.now() - start);
  return result;
};

/** Deterministic pseudo-random numbers, so every run seeds the same graph. */
const random = (() => {
  let seed = 42;
  return () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
})();
const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)] as T;

describe('relations load check', () => {
  let app: NestExpressApplication;
  let http: Client;
  let prisma: PrismaService;
  let spansOnDoc: string[];
  let chainMember: string;

  const base = (kind: string, layer: string) => ({
    project_uri: PROJECT,
    layer_uri: `https://id.annophis.example/layers/${layer}`,
    schema_uri: `https://id.annophis.example/layers/${layer}/1`,
    kind,
    body: { n: 1 },
    status: 'suggested',
    creator_id: 'https://id.annophis.example/users/load',
    modified_by: 'https://id.annophis.example/users/load',
  });

  const insertAnnotations = async (rows: ReturnType<typeof base>[]): Promise<string[]> => {
    const ids: string[] = [];
    for (let i = 0; i < rows.length; i += 1000) {
      const created = await prisma.annotation.createManyAndReturn({ data: rows.slice(i, i + 1000), select: { id: true } });
      ids.push(...created.map((row) => row.id));
    }
    return ids;
  };

  const insertSpans = async (count: number, sourceOf: (i: number) => string) => {
    const ids = await insertAnnotations(Array.from({ length: count }, () => base('span', 'person-mention')));
    const targets = ids.map((id, i) => ({
      annotation_id: id,
      ordinal: 0,
      source_uri: sourceOf(i),
      selectors: [{ type: 'TextPositionSelector', start: i, end: i + 1 }],
    }));
    for (let i = 0; i < targets.length; i += 1000) await prisma.annotation_target.createMany({ data: targets.slice(i, i + 1000) });
    return ids;
  };

  const insertRelations = async (count: number, endpoints: string[]) => {
    const ids = await insertAnnotations(Array.from({ length: count }, () => base('relation', 'relations')));
    const refs = ids.flatMap((id) => {
      const from = pick(endpoints);
      let to = pick(endpoints);
      while (to === from) to = pick(endpoints);
      return [
        { annotation_id: id, role: 'from', ordinal: 0, ref_annotation_id: from },
        { annotation_id: id, role: 'to', ordinal: 0, ref_annotation_id: to },
      ];
    });
    for (let i = 0; i < refs.length; i += 1000) await prisma.annotation_ref.createMany({ data: refs.slice(i, i + 1000) });
  };

  const insertChains = async (count: number, members: string[]) => {
    const ids = await insertAnnotations(Array.from({ length: count }, () => base('chain', 'chains')));
    const refs = ids.flatMap((id, c) =>
      Array.from({ length: CHAIN_LENGTH }, (_, ordinal) => ({
        annotation_id: id,
        role: 'member',
        ordinal,
        ref_annotation_id: members[(c * CHAIN_LENGTH + ordinal) % members.length] as string,
      })),
    );
    await prisma.annotation_ref.createMany({ data: refs });
  };

  const explain = async (sql: string, param: string): Promise<string> => {
    const rows = await prisma.$queryRawUnsafe<{ 'QUERY PLAN': unknown }[]>(`EXPLAIN (FORMAT JSON) ${sql}`, param);
    return JSON.stringify(rows[0]?.['QUERY PLAN']);
  };

  beforeAll(async () => {
    app = await createTestApp();
    http = await clientFor(app);
    prisma = app.get(PrismaService);
    await resetDatabase(app);

    await timed('seed', async () => {
      spansOnDoc = await insertSpans(SPANS_ON_DOC, () => DOC);
      const elsewhere = await insertSpans(SPANS_ELSEWHERE, (i) => `https://id.annophis.example/texts/other-${i % OTHER_DOCS}/versions/1`);
      await insertRelations(RELATIONS_ON_DOC, spansOnDoc);
      await insertChains(CHAINS_ON_DOC, spansOnDoc);
      await insertRelations(RELATIONS_ELSEWHERE, elsewhere);
      await prisma.$executeRawUnsafe('ANALYZE');
    });
    chainMember = spansOnDoc[0] as string;
  });

  afterAll(async () => {
    console.table(timings);
    await app.close();
  });

  it(`reads all relations and chains on a document within ${BUDGET_MS.documentRead} ms`, async () => {
    await http().get('/annotations').query({ refTarget: DOC, limit: 1 }).expect(200); // warm-up
    const items = await timed('documentRead (refTarget, 3 pages of 1000)', async () => {
      const all: { id: string }[] = [];
      let cursor: string | undefined;
      do {
        const page = await http()
          .get('/annotations')
          .query({ refTarget: DOC, limit: 1000, ...(cursor ? { cursor } : {}) })
          .expect(200);
        all.push(...page.body.items);
        cursor = page.body.nextCursor ?? undefined;
      } while (cursor);
      return all;
    });
    expect(new Set(items.map((a) => a.id)).size).toBe(RELATIONS_ON_DOC + CHAINS_ON_DOC);
    expect(timings['documentRead (refTarget, 3 pages of 1000)']).toBeLessThan(BUDGET_MS.documentRead);
  });

  it(`looks up what points at an annotation within ${BUDGET_MS.refLookup} ms`, async () => {
    const span = spansOnDoc[1] as string;
    await http().get('/annotations').query({ ref: span }).expect(200); // warm-up
    await timed('refLookup (ref=X)', () => http().get('/annotations').query({ ref: span }).expect(200));
    expect(timings['refLookup (ref=X)']).toBeLessThan(BUDGET_MS.refLookup);
  });

  it(`finds the chains of an annotation within ${BUDGET_MS.chainLookup} ms`, async () => {
    await http().get('/annotations').query({ ref: chainMember, kind: 'chain' }).expect(200); // warm-up
    const res = await timed('chainLookup (ref=X&kind=chain)', () =>
      http().get('/annotations').query({ ref: chainMember, kind: 'chain' }).expect(200),
    );
    expect(res.body.items.length).toBeGreaterThan(0);
    expect(timings['chainLookup (ref=X&kind=chain)']).toBeLessThan(BUDGET_MS.chainLookup);
  });

  it('uses the (ref_annotation_id, role) index for the reverse lookups', async () => {
    const startingAt = await explain(
      `SELECT annotation_id FROM annotation_ref WHERE ref_annotation_id = $1::uuid AND role = 'from'`,
      spansOnDoc[1] as string,
    );
    const chains = await explain(
      `SELECT m.annotation_id AS chain_id, m.ordinal, m.ref_annotation_id AS member_id
         FROM annotation_ref c
         JOIN annotation_ref m ON m.annotation_id = c.annotation_id AND m.role = 'member'
        WHERE c.ref_annotation_id = $1::uuid AND c.role = 'member'
        ORDER BY m.annotation_id, m.ordinal`,
      chainMember,
    );
    const documentRead = await explain(
      `SELECT DISTINCT r.annotation_id FROM annotation_target t
         JOIN annotation_ref r ON r.ref_annotation_id = t.annotation_id
        WHERE t.source_uri = $1`,
      DOC,
    );
    console.log('plan: relations starting at X\n', startingAt);
    console.log('plan: chains of X\n', chains);
    console.log('plan: relations on document D\n', documentRead);
    expect(startingAt).toContain(INDEX);
    expect(chains).toContain(INDEX);
  });
});
