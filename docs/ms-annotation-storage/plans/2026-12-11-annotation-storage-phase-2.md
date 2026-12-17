# Annotation Storage — Phase 2 Implementation Plan (relations and chains)

> **Status (2026-12-15):** executed; merged with phases 0–3 in [#29](https://github.com/GhentCDH/annophis/pull/29).
> Companion documents: [roadmap](2026-10-05-annotation-storage-roadmap.md) · [phase 0–1 plan](2026-10-05-annotation-storage-phase-0-1.md) · [design](../annotation-storage-design.md) (sections 3 "Annotation kinds", "Relations: queries and indexes"; 4 API; 5 Validation; 7 Errors; 8 Testing; D29).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `ms-annotation` stores relations (`from`/`to`) and chains (ordered `member`s) as
annotations with refs, enforces the structural rules and the delete block (D29), answers
"what points at X", "which chains contain X" and "all relations on document D", and
reports malformed query and path parameters as 400.

**Architecture:** One new table, `annotation_ref` (the design's edge table, with the
`(ref_annotation_id, role) INCLUDE (annotation_id)` index), written and read together with
the annotation, like `annotation_target`. The API carries refs as a `refs` array next to
`targets`. Kind rules (which kinds have targets or refs) live in the shared Zod schema;
rules that need the database (referenced annotations exist, same project, not itself,
delete blocked) live in the service and are backed by foreign keys, so races end in a
clean 409/422 instead of a 500. Everything else (stack, layout, conventions) is as in the
phase 0–1 plan.

**Tech Stack:** unchanged (NestJS 12, Zod 4 + nestjs-zod, Prisma 7 from SQL via `db pull`,
PostgreSQL 18, Vitest + Testcontainers). No new packages.

**Spec:** `annophis/docs/annotation-storage/annotation-storage-design.md` and
`decision-log.md` (D29, D31, D38/O16); the phase 0–1 plan's Global Constraints apply
unchanged.

## Decisions this plan adds to the design (review these)

The design defines the table, the index, the delete rule and the `ref=` filter, but not
these. They are the plan's calls:

| # | Topic | Decision | Why |
|---|---|---|---|
| P2-1 | Refs in the API | `refs: [{ role: 'from' \| 'to' \| 'member', annotationId: '<uuid>' }]`, next to `targets`, default `[]`. Chain members are ordered by their position in the array; `from`/`to` order doesn't matter. Responses list `from`, `to`, then members in order | mirrors `annotation_ref` one-to-one, same shape for every kind, and it's what the event snapshot will carry (design §6: "annotation fields, targets … and refs") |
| P2-2 | Document read for the editor | new list filter `refTarget=<uri>`: relations and chains with a ref to an annotation whose target `source` or `documentUri` is `<uri>` (the design's "all relations within document D", two joins). Counts as a main filter | relations have no targets, so `target=` can't return them; without this the editor needs one call per span |
| P2-3 | Chain lookup | no separate endpoint: `GET /annotations?ref=X&kind=chain` returns every chain containing X with its ordered members | one indexed query (design: "Chains"), no new resource |
| P2-4 | Invalid refs | 422 `validation-failed` with pointers, codes `ref-not-found` (missing or deleted), `ref-other-project`, `ref-self` | they are validation failures of the request body (design §5, check 3) |
| P2-5 | Delete while referenced | 409 `annotation-referenced` with `referencedBy`: the ids of up to 100 referencing relations/chains | D29; the client needs to know what to delete first |
| P2-6 | Query and path parameters | invalid values give 400 `invalid-parameters` with `errors: [{ parameter, code, message }]`; body errors stay 422 `validation-failed` | spec §7; settles the deferred finding from the phase 1 review (decided with the user 2026-12-11) |
| P2-7 | Duplicate chain members | a chain listing the same annotation twice is a 422 | a member twice in one chain has no meaning; `from` = `to` stays allowed (a layer rule, not storage's, D31) |
| P2-8 | Relations load check | own Nx target `load-check` (Testcontainers, seeded data, latency budgets and plan checks), run on demand, not in CI yet | timing budgets on shared CI runners are flaky; phase 6 decides about CI |

## Global Constraints

All Global Constraints of the phase 0–1 plan apply (camelCase JSON, flat resources, URIs,
RFC 9457 problems with `urn:annophis:problem:<slug>`, ETag/If-Match, SQL-first schema
with `db pull`, never `prisma migrate dev`, repo style: `type` over `interface`, arrow
functions, explicit `@Inject`, no crouton, no NATS). In addition:

- Ref roles: exactly `from`, `to`, `member`. `ordinal` is 0 for `from`/`to` and the member position (0-based) for `member`.
- Kind rules: `span` → ≥ 1 target, each with selectors, no refs; `document` → exactly one target without selectors, no refs; `relation` → no targets, exactly one `from` and one `to`, no `member`; `chain` → no targets, ≥ 1 `member`, no `from`/`to`, no duplicate members.
- Referenced annotations must exist (not deleted), be in the same project and not be the annotation itself.
- Deleting an annotation that a relation or chain references is always a 409 (D29). Deleting a relation or chain itself removes its refs.
- A list request needs at least one of `project`, `target`, `schema`, `origin`, `ref`, `refTarget` (else 400 `missing-filter`).
- The new migration is a new file; the phase 1 migration is never edited.

## Review Focus

1. **A ref racing a delete** — creating a relation to X while X is being deleted must end in either 201 + the delete answering 409, or the delete succeeding + the create answering 422 `ref-not-found`; never a 500 and never a dangling ref. Tests in Tasks 2.4 and 2.5 (forced with spies, as in phase 1).
2. **Retried create of a relation with `from`/`to` in a different order** — same content, so 200, not 409. Test in Task 2.3 (`canonicalRefs`) and Task 2.4.
3. **PATCH that turns a span into a relation, or a relation into a chain** — the merged result must satisfy the new kind's rules (422 otherwise), and the old targets/refs must be replaced, not merged. Test in Task 2.4.
4. **A chain referencing itself through a PUT** (its own id in `refs`) — 422 `ref-self`, also guarded by a CHECK constraint. Test in Task 2.4.
5. **`refTarget=` with a versioned and an unversioned text URI** — both return the relations touching that text, without duplicates when a relation's two endpoints are both on it. Test in Task 2.6.

---

### Task 2.1: Query and path parameter errors are 400

**Why:** Spec §7 says malformed parameters are 400; today a bad `limit` or `project` gives
422 because every Zod failure maps to 422, while a bad `:id` already gives 400. 400 means
"your request is malformed" (a bug in the calling code), 422 "the annotation you sent is
invalid" (a data problem). The global validation pipe knows where a value came from
(`metadata.type`), so it can tell them apart. The same task points the repo's copies of
the plans at the issues filed today (#27, #28).

**Files:**
- Create: `<app>/src/common/validation/validation.pipe.ts`, `validation.pipe.spec.ts`; export from `src/common/index.ts`
- Modify: `<app>/src/app/app.module.ts` (`APP_PIPE` → the new pipe), `src/annotations/problems.ts`, `test/annotations-list.int.spec.ts`, `test/annotations-create-read.int.spec.ts` (the NUL-in-query case now expects 400)
- Modify: `docs/annotation-storage/plans/*.md` (issue references)

**Interfaces:**
- Produces: `class AnnophisValidationPipe extends ZodValidationPipe` — `transform(value, metadata)`: body errors rethrown unchanged (→ 422 `validation-failed`); `query`/`param`/`custom` errors → `ProblemException` 400 `invalid-parameters`, `errors: { parameter: string; code: string; message: string }[]` (`parameter` = `metadata.data` for a single named param, else the issue path joined with `.`).

- [ ] **Step 1: Write the failing tests**

`validation.pipe.spec.ts` (unit, real `createZodDto` classes):
```ts
const Query = createZodDto(z.strictObject({ limit: z.coerce.number().int().max(10) }));
const Body = createZodDto(z.strictObject({ name: z.string() }));

it('turns query errors into a 400 invalid-parameters problem naming the parameter', async () => {
  const error = await capture(() => new AnnophisValidationPipe().transform({ limit: 'abc' }, { type: 'query', metatype: Query }));
  expect(error).toBeInstanceOf(ProblemException);
  expect((error as ProblemException).problem).toMatchObject({
    status: 400,
    type: 'invalid-parameters',
    extensions: { errors: [expect.objectContaining({ parameter: 'limit', code: 'invalid_type' })] },
  });
});

it('leaves body errors to the 422 validation-failed path', async () => {
  const error = await capture(() => new AnnophisValidationPipe().transform({ name: 1 }, { type: 'body', metatype: Body }));
  expect(error).toBeInstanceOf(ZodValidationException);
});
```
(`capture` = a small local helper returning the thrown value; `transform` may be sync or async in nestjs-zod, so await it.)

Integration, `annotations-list.int.spec.ts`:
```ts
it('reports malformed query parameters as 400 invalid-parameters', async () => {
  const limit = await http().get('/annotations').query({ project: PROJECT, limit: 'abc' }).expect(400);
  expect(limit.body).toMatchObject({ type: 'urn:annophis:problem:invalid-parameters', errors: [expect.objectContaining({ parameter: 'limit' })] });
  await http().get('/annotations').query({ project: 'not-a-uri' }).expect(400);
});
```
and in `annotations-create-read.int.spec.ts` change the NUL-in-query expectation from 422 to 400.

- [ ] **Step 2: Run to see them fail** — `pnpm nx run-many -t test integration -p ms-annotation-backend`. Expected: the unit spec fails (module missing), the list case gets 422.

- [ ] **Step 3: Implement** the pipe (subclass nestjs-zod's `ZodValidationPipe`, catch `ZodValidationException` when `metadata.type !== 'body'`), add `Problems.invalidParameters(errors)` (400, `invalid-parameters`, title "Invalid parameters"), and bind `{ provide: APP_PIPE, useClass: AnnophisValidationPipe }`.

- [ ] **Step 4: Point the plan copies at the issues.** In `docs/annotation-storage/plans/2026-10-05-*.md`, replace "(GitHub issue, to be filed)" / "proposal issue" / "to be filed" with links to https://github.com/GhentCDH/annophis/issues/27 and /28. Do the same in `apps/ms-annotation/README.md` ("Open platform issues").

- [ ] **Step 5: Run to see them pass** — `pnpm nx run-many -t test integration lint typecheck -p ms-annotation-backend`. Expected: all green.

- [ ] **Step 6: Commit** — `fix(ms-annotation): report malformed query and path parameters as 400`.

### Task 2.2: The `annotation_ref` table

**Why:** The edge table from the design: one row per ref, cascading with the relation or
chain that owns it, and a plain foreign key (no cascade) to the referenced annotation, so
the database itself refuses a dangling ref or a delete that would create one (D29). The
`INCLUDE` index answers every reverse lookup (what points at X, which chains contain X,
the document read) from the index alone.

**Files:**
- Create: `apps/ms-annotation/prisma/migrations/20261212090000_annotation_refs/migration.sql`
- Regenerate: `apps/ms-annotation/prisma/schema.prisma` (`db-pull`), the client (`prisma-generate`)
- Modify: `<app>/test/support/database.ts` (truncate `annotation_ref` too)

**Interfaces:**
- Produces: Prisma model `annotation_ref` and **two relation fields on `annotation`** whose names `db pull` generates (something like `annotation_ref_annotation_ref_annotation_idToannotation` for the refs an annotation *owns* and `annotation_ref_annotation_ref_ref_annotation_idToannotation` for the refs that *point at* it). Read the real names from `schema.prisma` and use them only in the repository and the query builder, behind a constant `OWN_REFS` (the incoming side is queried through `annotation_ref.ref_annotation_id` directly). On `annotation_ref`, the relation field to the referenced annotation is likewise generated; call it `REF_TARGET` in code.

- [ ] **Step 1: Write the migration**

```sql
-- Members of relations (from/to) and chains (member, ordered): the platform's edge table.
CREATE TABLE annotation_ref (
  annotation_id      uuid    NOT NULL REFERENCES annotation (id) ON DELETE CASCADE,
  role               text    NOT NULL CHECK (role IN ('from', 'to', 'member')),
  ordinal            integer NOT NULL CHECK (ordinal >= 0),
  ref_annotation_id  uuid    NOT NULL REFERENCES annotation (id),   -- no cascade: deleting a referenced annotation is blocked (D29)
  PRIMARY KEY (annotation_id, role, ordinal),
  CHECK (role = 'member' OR ordinal = 0),
  CHECK (annotation_id <> ref_annotation_id)
);
-- Reverse lookups (what points at X, chains of X, the document read) from the index alone.
CREATE INDEX annotation_ref_ref_annotation_id_role_idx
  ON annotation_ref (ref_annotation_id, role) INCLUDE (annotation_id);
```

- [ ] **Step 2: Apply, introspect, generate** — `db-deploy`, `db-pull`, `prisma-generate` (targets of `ms-annotation-backend`). Expected: "Introspected 4 models"; note the generated relation field names (Interfaces above). `db pull` can't express `INCLUDE`; that's fine (the SQL is the source of truth).

- [ ] **Step 3: Run the integration suite** — `pnpm nx run ms-annotation-backend:integration`. Expected: `schema.int.spec.ts` passes with the committed `schema.prisma` (it fails if you forgot Step 2), everything else still green after adding `annotation_ref` to the `TRUNCATE` in `test/support/database.ts`.

- [ ] **Step 4: Commit** — `feat(ms-annotation): add the annotation_ref table`.

### Task 2.3: Refs and the four kinds in the shared schema

**Why:** The kind rules are generic structural checks (design §5, check 1), the same for
every layer, so they belong in the shared Zod schema next to the target rules: the editor
can run them before sending. `canonicalRefs` puts refs in one order (`from`, `to`, then
members as given), so a retried relation with `from`/`to` swapped counts as the same
content (Review Focus 2).

**Files:**
- Modify: `libs/contracts/src/lib/ms-annotation/{annotation.ts, annotation.spec.ts, list-query.ts, list-query.spec.ts, index.ts}`
- Create: `libs/contracts/src/lib/ms-annotation/{ref.ts, ref.spec.ts}`

**Interfaces:**
- Produces:
  - `refRoles = ['from', 'to', 'member'] as const`, `refSchema` (strict: `role`, `annotationId: z.uuid()`), `type Ref`
  - `canonicalRefs(refs: Ref[]): Ref[]` — stable: `from` first, then `to`, then members in their given order
  - `supportedKinds` becomes `annotationKinds` (all four); `annotationFields` gains `refs: z.array(refSchema).default([])`; `annotationSchema` (response) includes `refs`
  - `listAnnotationsQuerySchema` gains `ref: z.uuid().optional()` and `refTarget: AbsoluteUri.optional()`

- [ ] **Step 1: Write the failing tests**

`ref.spec.ts`:
```ts
const A = '0199b0a0-0000-7000-8000-00000000000a';
const B = '0199b0a0-0000-7000-8000-00000000000b';
const C = '0199b0a0-0000-7000-8000-00000000000c';

it('orders from, to, then members as given', () => {
  expect(canonicalRefs([
    { role: 'member', annotationId: C }, { role: 'to', annotationId: B },
    { role: 'member', annotationId: A }, { role: 'from', annotationId: A },
  ])).toEqual([
    { role: 'from', annotationId: A }, { role: 'to', annotationId: B },
    { role: 'member', annotationId: C }, { role: 'member', annotationId: A },
  ]);
});
```

In `annotation.spec.ts`, replace `does not accept relation or chain yet (phase 2)` with
(using `relation = { ...span, kind: 'relation', targets: [], refs: [{ role: 'from', annotationId: A }, { role: 'to', annotationId: B }] }`
and `chain = { ...span, kind: 'chain', targets: [], refs: [A, B, C].map((id) => ({ role: 'member', annotationId: id })) }`):

| Test | Input | Expected `issuePaths` |
|---|---|---|
| accepts a relation | `relation` | `[]` |
| accepts a chain | `chain` | `[]` |
| a relation needs exactly one from and one to | `{ ...relation, refs: [relation.refs[0]] }` | `['refs']` |
| a relation has no targets | `{ ...relation, targets: span.targets }` | `['targets']` |
| a relation has no members | `{ ...relation, refs: [...relation.refs, { role: 'member', annotationId: C }] }` | `['refs']` |
| a chain needs members only | `{ ...chain, refs: [] }` / `{ ...chain, refs: [...chain.refs, relation.refs[0]] }` | `['refs']` / `['refs']` |
| a chain lists each member once | `{ ...chain, refs: [...chain.refs, chain.refs[0]] }` | `['refs/3/annotationId']` |
| a span has no refs | `{ ...span, refs: relation.refs }` | `['refs']` |
| refs are strict | `{ ...relation, refs: [{ role: 'from', annotationId: 'x' }, relation.refs[1]] }` | `['refs/0/annotationId']` |

In `list-query.spec.ts`: `ref` must be a uuid, `refTarget` an absolute URI (`safeParse` fails on `'x'` for both).

- [ ] **Step 2: Run to see them fail** — `pnpm nx test contracts`.

- [ ] **Step 3: Implement** `ref.ts`, extend `annotationFields` and `checkKindStructure` with the Global Constraints' kind rules (issues on `['refs']` / `['targets']` for count and role violations, on `['refs', i, 'annotationId']` for a duplicate member), widen `kind` to all four kinds (the list query's `kind` filter too), export from `index.ts`.

- [ ] **Step 4: Run to see them pass** — `pnpm nx run-many -t test lint typecheck -p contracts domain-types ms-annotation-backend`. The backend's typecheck may fail where it relied on `supportedKinds` or on `refs` being absent: fix those spots in this task (mapper and repository get refs in Task 2.4; until then the mapper returns `refs: []`).

- [ ] **Step 5: Commit** — `feat(contracts): relations and chains in the ms-annotation schemas`.

### Task 2.4: Refs written and read with the annotation; ref checks

**Why:** Refs are part of the annotation's content: written in the same transaction as the
row (insert, replace), read back with it, compared in idempotent retries, and validated
against the database: referenced annotations must exist, be in the same project and not
be the annotation itself (design §5, check 3). The foreign key backs the existence check,
so a referenced annotation deleted between our check and our insert surfaces as Prisma
`P2003`, which the service maps to the same 422 (Review Focus 1).

**Files:**
- Modify: `<app>/src/annotations/{annotation.mapper.ts, annotation.mapper.spec.ts, annotation.repository.ts, annotations.service.ts, problems.ts}`
- Modify: `<app>/test/support/fixtures.ts`
- Create: `<app>/test/annotations-relations.int.spec.ts`

**Interfaces:**
- Consumes: `Ref`, `canonicalRefs` (Task 2.3); `OWN_REFS`, `REF_TARGET` names (Task 2.2).
- Produces:
  - `AnnotationRow` now includes the owned refs; `toAnnotation(row)` returns `refs` in canonical order; `toRefCreates(refs: Ref[]): { role; ordinal; ref_annotation_id }[]` (members numbered 0…n-1 in order, `from`/`to` ordinal 0); `clientFields` includes `refs: canonicalRefs(source.refs)`
  - `AnnotationRepository.insert`/`replace` write refs; `findRefTargets(ids: string[], db: Db): Promise<{ id: string; project_uri: string }[]>`
  - `AnnotationsService.checkRefs(id: string | undefined, input: AnnotationInput, db: Db): Promise<void>` (private) — throws `Problems.invalidRefs(errors)` (422 `validation-failed`, `errors: [{ pointer: '/refs/<i>/annotationId', code: 'ref-not-found' | 'ref-other-project' | 'ref-self', message }]`)
  - fixtures: `aRelation(fromId: string, toId: string, overrides?)`, `aChain(memberIds: string[], overrides?)` (same project, layer and schema URIs ending in `/relations/1` and `/chains/1`)

- [ ] **Step 1: Write the failing tests**

Mapper unit test: a row with owned refs `[{ role: 'member', ordinal: 1, ref: B }, { role: 'member', ordinal: 0, ref: A }]` maps to `refs: [member A, member B]`; `toRefCreates([from A, to B, member C, member A])` → ordinals `[0, 0, 0, 1]`.

`annotations-relations.int.spec.ts` (spans `x`, `y`, `z` created in `beforeEach`):
- creates a relation between two spans and reads it back with `refs` (201, then GET equals the POST body)
- creates a chain and returns members in the order sent
- a ref to an unknown id → 422 with `errors: [{ pointer: '/refs/1/annotationId', code: 'ref-not-found' }]`
- a ref to a deleted annotation → 422 `ref-not-found`
- a ref to an annotation in another project → 422 `ref-other-project`
- a PUT of a chain that lists its own id → 422 `ref-self` (Review Focus 4)
- a retried create of a relation with `from`/`to` swapped → 200, same revision (Review Focus 2)
- PATCH turning span `x` into a relation (`{ kind: 'relation', targets: [], refs: [...] }`) → 200, `targets: []`; then PATCH `{ kind: 'chain' }` without changing refs → 422 (`refs`) (Review Focus 3)
- **race:** spy `repository.findRefTargets` to report `y` as existing while `y` is actually deleted (delete it first, then `mockResolvedValueOnce([{ id: y, project_uri: PROJECT }, …])`): the create answers 422 `ref-not-found`, not 500 (the FK's `P2003` mapped; Review Focus 1)

- [ ] **Step 2: Run to see them fail** — `pnpm nx run-many -t test integration -p ms-annotation-backend`.

- [ ] **Step 3: Implement**
  - mapper and repository: include owned refs ordered by `role`, `ordinal` wherever targets are included; write refs with `createMany` next to targets (insert: nested; replace: delete owned refs, recreate)
  - service: call `checkRefs` inside the write transaction of `create` (before insert) and `replace` (after `loadExisting`); `id` is known for replace and for client-supplied creates (self check); map a Prisma `P2003` on `annotation_ref_ref_annotation_id_fkey` during create/replace to `Problems.invalidRefs([{ code: 'ref-not-found', … }])` (pointer of the first ref whose target is gone, found by re-querying `findRefTargets`)
  - `Problems.invalidRefs(errors)`: 422, type `validation-failed`, title "Validation failed", `extensions: { errors }`

- [ ] **Step 4: Run to see them pass** — `pnpm nx run-many -t test integration lint typecheck -p ms-annotation-backend contracts`.

- [ ] **Step 5: Commit** — `feat(ms-annotation): store relations and chains with checked refs`.

### Task 2.5: Deleting a referenced annotation is blocked (D29)

**Why:** No silent data loss: an annotation that a relation or chain still points at can't
be deleted; the client deletes those first, and the 409 tells it which ones
(`referencedBy`). The check runs in the delete transaction; a ref that commits between the
check and the delete makes the delete hit the foreign key (`P2003`), mapped to the same 409
(Review Focus 1, other side).

**Files:**
- Modify: `<app>/src/annotations/{annotation.repository.ts, annotations.service.ts, problems.ts}`, `test/annotations-relations.int.spec.ts` (or a new `annotations-delete-referenced.int.spec.ts`)

**Interfaces:**
- Produces: `AnnotationRepository.findReferencedBy(id: string, take: number, db: Db): Promise<string[]>` (ids of relations/chains owning a ref to `id`, ordered); `Problems.referenced(id, referencedBy: string[])` — 409, type `annotation-referenced`, title "Annotation is referenced", `extensions: { referencedBy }`.

- [ ] **Step 1: Write the failing tests**
  - deleting span `x` while relation `r` points at it → 409 `annotation-referenced`, `referencedBy: [r]`, and `x` still readable
  - deleting the relation `r` first (204), then `x` → 204; `r`'s refs are gone (`GET ?ref=x` returns no items — add this assertion in Task 2.6 if `ref=` isn't there yet)
  - **race:** spy `findReferencedBy` to return `[]` once while `r` still exists: the delete answers 409 (the FK's `P2003` mapped), not 500
  - deleting a member of a chain → 409 with the chain's id

- [ ] **Step 2: Run to see them fail.**
- [ ] **Step 3: Implement** — in `delete`, after `loadExisting`: `findReferencedBy(id, 100, db)`; non-empty → `Problems.referenced`. Map `P2003` from `deleteWithTombstone` to `Problems.referenced(id, await findReferencedBy(…))`.
- [ ] **Step 4: Run to see them pass** — `pnpm nx run-many -t test integration lint typecheck -p ms-annotation-backend`.
- [ ] **Step 5: Commit** — `feat(ms-annotation): block deleting referenced annotations (D29)`.

### Task 2.6: List by `ref` and `refTarget`; chain lookup

**Why:** The read side of the edge table. `ref=X`: relations and chains that point at X,
any role (design §4). `ref=X&kind=chain` is the chain lookup: every chain containing X,
each with its members in order (P2-3). `refTarget=D`: the editor's "open a document" read
for relations (P2-2): relations and chains with at least one ref to an annotation whose
target is D, versioned (`source`) or unversioned (`documentUri`). Both are `EXISTS`
filters in Prisma, so a relation whose two endpoints are both on D appears once (Review
Focus 5).

**Files:**
- Modify: `<app>/src/annotations/{annotation-query.ts, annotation-query.spec.ts, annotations.service.ts, problems.ts}` (missing-filter text), `test/annotations-list.int.spec.ts` (or `annotations-relations.int.spec.ts`)

**Interfaces:**
- Produces: `buildAnnotationWhere` handles `ref` → `{ [OWN_REFS]: { some: { ref_annotation_id: ref } } }` and `refTarget` → `{ [OWN_REFS]: { some: { [REF_TARGET]: { annotation_target: { some: { OR: [{ source_uri: t }, { document_uri: t }] } } } } } }`; the main-filter rule includes `ref` and `refTarget`.

- [ ] **Step 1: Write the failing tests**
  - unit: `buildAnnotationWhere({ ref: X, limit: 10 }, null)` and `({ refTarget: TEXT, limit: 10 }, null)` produce the shapes above
  - integration (spans `x`, `y` on `TEXT_V3` with `documentUri: TEXT`, span `w` on another text; relation `r1` x→y, relation `r2` x→w, chain `c` [y, x]):
    - `?ref=x` → `r1`, `r2`, `c` (ids, in id order); `?ref=x&kind=chain` → `c` with `refs` members `[y, x]`
    - `?refTarget=TEXT_V3` → `r1`, `r2`, `c`, each once; `?refTarget=TEXT` → the same; `?refTarget=<other text>` → `r2`
    - `?ref=x` alone is accepted (main filter); `?kind=relation` alone → 400 `missing-filter`
    - `?ref=not-a-uuid` → 400 `invalid-parameters` (Task 2.1)

- [ ] **Step 2: Run to see them fail.**
- [ ] **Step 3: Implement** (and update `Problems.missingFilter`'s detail: "Give at least one of: project, target, schema, origin, ref, refTarget").
- [ ] **Step 4: Run to see them pass** — `pnpm nx run-many -t test integration lint typecheck -p ms-annotation-backend`.
- [ ] **Step 5: Commit** — `feat(ms-annotation): list relations and chains by ref and by document`.

### Task 2.7: Relations load check, docs

**Why:** Design §8: measure the editor's main read at realistic size before optimizing, and
confirm the query plans use the `(ref_annotation_id, role)` index. Numbers decide whether
the design's "no denormalization" holds. Timing budgets on shared CI runners are flaky,
so this is an on-demand target (P2-8); the plan checks (`EXPLAIN`) are the stable part.

**Files:**
- Create: `<app>/vitest.load.config.mts` (like `vitest.int.config.mts`, `include: ['test/load/**/*.load.spec.ts']`, same `globalSetup`/`setupFiles`, `testTimeout: 300_000`), `<app>/test/load/relations.load.spec.ts`
- Modify: `<app>/project.json` (target `load-check`, `dependsOn: ['prisma-generate']`), `apps/ms-annotation/README.md`, `AGENTS.md` (commands), `docs/annotation-storage/annotation-storage-design.md` (implementation notes, phase 2)

- [ ] **Step 1: Write the load check** — seed through `PrismaService` with `createMany` in batches (no HTTP): document D with 5,000 spans, 2,000 relations between them and 100 chains of 5 members, plus 20,000 spans and 5,000 relations on other documents; `ANALYZE`. Then, through the HTTP API with a token:
  - `GET /annotations?refTarget=D` paged with `limit=1000` until `nextCursor` is null: collects exactly 2,100 items; total time printed; budget 3 s
  - `GET /annotations?ref=<a span on D>`: budget 100 ms
  - `GET /annotations?ref=<a chain member>&kind=chain`: budget 100 ms
  - `EXPLAIN (FORMAT JSON)` of the design's two SQL queries ("all relations that touch document D", "all members of every chain X belongs to") mentions `annotation_ref_ref_annotation_id_role_idx`
  Print a small table of the measured times (the numbers are the deliverable).
- [ ] **Step 2: Run it** — `pnpm nx run ms-annotation-backend:load-check`. Expected: passes; record the printed timings in the implementation notes. If a budget fails, don't loosen it silently: record the numbers and raise it with the user (that's the design's denormalization question).
- [ ] **Step 3: Docs** — README (relations, chains, `ref`, `refTarget`, `load-check`), `AGENTS.md` command line, and "Implementation notes (phase 2)" in the design doc: P2-1…P2-8 and the measured timings.
- [ ] **Step 4: Run everything** — `pnpm nx run-many -t lint typecheck test build --exclude=e2e` and `pnpm nx run ms-annotation-backend:integration`.
- [ ] **Step 5: Commit** — `test(ms-annotation): relations load check and phase 2 notes`.

---

## Self-review

- **Spec coverage (phase 2 of the roadmap):** `annotation_ref` table + index ✓ 2.2; kinds `relation`/`chain` ✓ 2.3; structural checks (refs exist, same project; kind ↔ targets/refs) ✓ 2.3–2.4; delete blocked → 409 ✓ 2.5; `ref=` filter ✓ 2.6; chain lookup ✓ 2.6 (P2-3); relations load check ✓ 2.7; plus the 400/422 decision ✓ 2.1. Not here: batch and limits (phase 3), layer schemas (phase 4), events (phase 5), per-link chain data (O16, deferred).
- **Type consistency:** `Ref`, `refSchema`, `canonicalRefs`, `toRefCreates`, `findRefTargets`, `findReferencedBy`, `checkRefs`, `Problems.invalidRefs/referenced/invalidParameters`, `OWN_REFS`/`REF_TARGET`, `AnnophisValidationPipe` are defined once and used with the same names.
- **Review Focus:** 1 → 2.4 + 2.5 (both sides of the race); 2 → 2.3 + 2.4; 3 → 2.4; 4 → 2.4 (+ CHECK in 2.2); 5 → 2.6.

## Execution handoff

Same branch (`feat/ms-annotation-storage`), same executor setup as phases 0–1. Push and PR
after phase 3.
