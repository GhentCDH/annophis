# Annotation Storage — Phase 3 Implementation Plan (batch writes and limits)

> **Status (2026-12-15):** executed; merged with phases 0–3 in [#29](https://github.com/GhentCDH/annophis/pull/29).
> Companion documents: [roadmap](2026-10-05-annotation-storage-roadmap.md) · [phase 0–1 plan](2026-10-05-annotation-storage-phase-0-1.md) · [phase 2 plan](2026-12-11-annotation-storage-phase-2.md) · [design](../annotation-storage-design.md) (§4 API incl. "Limits (D34)" and "Client-supplied ids (D32)", §5 Validation, §7 Errors, §8 Testing; decision log D32, D34; jobs-service.md §6).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `ms-annotation` enforces the D34 limits on every write (422 with a pointer, 413
for an oversized request) and accepts up to 1000 annotations in one
`POST /annotations:batch`, with one result per item, valid items committed together, and
the same idempotent client-id rules as a single create.

**Architecture:** Limits are configuration (env, validated at startup) checked by one pure
function on every create/replace/patch/batch item. The single-create path is refactored
into a core that runs inside a given transaction; the batch endpoint runs that core for
each item, in order, inside one transaction, with a savepoint per item so that a failing
item (validation, refs, conflict, or a database error from a race) is rolled back alone
and reported, while the others commit together. Because items run in order in the same
transaction, a relation can reference spans created earlier in the same batch.

**Tech Stack:** unchanged. No new packages.

**Spec:** `annophis/docs/annotation-storage/annotation-storage-design.md`, `decision-log.md`
(D32, D34), `jobs-service.md`; the Global Constraints of the phase 0–1 and phase 2 plans
apply unchanged.

## Decisions this plan adds to the design (review these)

| # | Topic | Decision | Why |
|---|---|---|---|
| P3-1 | What a batch does | **Creates only**, with D32's client-id rules per item: new id → `created`; same id and content → `exists`; same id, different content → failed (`annotation-exists`); deleted id → failed (`annotation-id-deleted`). Updates stay on `PUT`/`PATCH` | the design's batch row says "create or update", but its D32 section only defines creates; ML output and imports create, corrections and acceptance are single edits guarded by `If-Match`. A batch update with per-item ETags can be added later without breaking this shape |
| P3-2 | Request shape | `{ "items": [ …annotation create bodies… ] }`, 1…1000 items | an object leaves room for later options (e.g. jobs-service's `replaces`) |
| P3-3 | Result shape | `200 { "results": [{ index, status: 'created' \| 'exists' \| 'failed', id?, revision?, problem? }] }`, one per item, in order. `id` + `revision` for created/exists; `problem` for failed: the same problem document the single endpoint would return for that item (without `instance`), pointers relative to the item (`/body/name`) | design §7: `{index, id?, status, errors?}`; reusing the problem document means a client handles batch and single errors with the same code |
| P3-4 | Partial success | valid items commit together in one transaction; each item runs in a `SAVEPOINT`, so a failure (validation, refs, conflict, or a database error such as a unique or foreign-key violation from a concurrent writer) rolls back that item only | design §4: "valid items committed together"; without savepoints, one database error would abort the whole transaction |
| P3-5 | Refs inside a batch | an item may reference annotations created **earlier in the same batch** (by client id); a ref to a later item, or to an item that failed, is `ref-not-found` | relation extraction output arrives with its spans; items run in order in one transaction, so earlier items are visible to later ref checks |
| P3-6 | Limits | D34 defaults, configurable: `LIMIT_BATCH_ITEMS=1000`, `LIMIT_BODY_BYTES=65536` (the annotation's `body`, serialized), `LIMIT_TARGETS=100`, `LIMIT_SELECTORS_PER_TARGET=50`, `LIMIT_SELECTOR_BYTES=65536` (one target's selectors, serialized), plus `LIMIT_REFS=1000` (refs per annotation, not in D34: bounds chains) and `MAX_REQUEST_BYTES=10mb` (HTTP body). Over a field limit → 422 `validation-failed` with a pointer and code `too-large` / `too-many`; over the item count or request size → 413 | D34 + design §4 "Limits"; `LIMIT_REFS` and `MAX_REQUEST_BYTES` close gaps the reviews found |
| P3-7 | Route | `POST /annotations:batch` (the colon escaped for Express 5's router). If the escaped route can't be registered, fall back to `POST /annotations/batch` and record a ruling | the design's path |

## Global Constraints

The Global Constraints of the phase 0–1 and phase 2 plans apply (RFC 9457 problems,
`urn:annophis:problem:<slug>`, D32 idempotency, explicit `@Inject`, repo style, no crouton,
no NATS, SQL-first schema). In addition:

- Limits come from env (`envSchema`), validated at startup; defaults as in P3-6. Byte sizes are `Buffer.byteLength(JSON.stringify(value))`.
- A limit check runs on every write path: `POST /annotations`, `PUT`, `PATCH` (on the merged result) and every batch item.
- A batch never returns a 5xx for an item: every item ends as `created`, `exists` or `failed`.
- A batch is all-or-nothing only for its valid items: either all of them commit, or (on a failure outside the items, e.g. the connection drops) none, and the response is then a 5xx problem.

## Review Focus

1. **A database error on one item mid-batch** (a unique violation from a concurrent writer of the same client id, or a foreign-key violation from a concurrent delete of a referenced annotation) must fail only that item, with the problem a single create would give, and must not abort the transaction for the others. Test in Task 3.3 (forced with spies).
2. **An item referencing an earlier item that failed** must fail with `ref-not-found`, not commit a dangling ref. Test in Task 3.3.
3. **Re-sending the same batch after a partial success** (failed items fixed): previously created items report `exists` with their revision, fixed items are `created`. Test in Task 3.3.
4. **Error pointers inside a batch** are relative to the item and its `index` is right, also for the 22nd item of a batch. Test in Task 3.3.
5. **Limits at the boundary:** exactly 100 targets, 50 selectors, a 64 KB body and 1000 items are accepted; one more is refused. Tests in Tasks 3.1 and 3.3.

---

### Task 3.1: Limits on every write

**Why:** D34's limits protect the database and every consumer (search, publisher, editor)
from pathological annotations. They are configuration, not schema, so they're checked by
the service with values from env; the shared schema stays limit-free (the editor can read
the defaults from the docs). One pure function returns all violations with pointers, so a
client sees every problem at once. The HTTP body limit becomes configurable too and its
413 a problem document.

**Files:**
- Create: `<app>/src/annotations/limits.ts`, `limits.spec.ts`; `<app>/test/annotations-limits.int.spec.ts`
- Modify: `<app>/src/config/env.schema.ts` (+ spec), `src/app/configure-app.ts` (body limit from config), `src/annotations/annotations.service.ts` (create, replace — patch goes through replace), `src/annotations/problems.ts`, `apps/ms-annotation/.env.example`

**Interfaces:**
- Produces:
  - `Env` gains `LIMIT_BATCH_ITEMS`, `LIMIT_BODY_BYTES`, `LIMIT_TARGETS`, `LIMIT_SELECTORS_PER_TARGET`, `LIMIT_SELECTOR_BYTES`, `LIMIT_REFS` (positive ints, defaults P3-6), `MAX_REQUEST_BYTES` (string like `10mb`, default `10mb`)
  - `type Limits = { bodyBytes: number; targets: number; selectorsPerTarget: number; selectorBytes: number; refs: number }`, `limitsFrom(env: Env): Limits`
  - `checkLimits(input: AnnotationInput, limits: Limits): LimitError[]` with `type LimitError = { pointer: string; code: 'too-large' | 'too-many'; message: string }`
  - `Problems.overLimit(errors: LimitError[])` — 422 `validation-failed`, `extensions: { errors }`
  - `configureApp(app)` reads `MAX_REQUEST_BYTES` from `ConfigService`

- [ ] **Step 1: Write the failing tests**

`limits.spec.ts` (with `limits = { bodyBytes: 100, targets: 2, selectorsPerTarget: 2, selectorBytes: 100, refs: 2 }` and a valid span `input`):

| Test | Input change | Expected |
|---|---|---|
| accepts values at the limits | body serializing to exactly 100 bytes, 2 targets with 2 selectors each | `[]` |
| body too large | body serializing to 101 bytes | `[{ pointer: '/body', code: 'too-large' }]` (match with `objectContaining`) |
| too many targets | 3 targets | `[{ pointer: '/targets', code: 'too-many' }]` |
| too many selectors | target 1 with 3 selectors | `[{ pointer: '/targets/1/selectors', code: 'too-many' }]` |
| selectors too large | target 0's selectors serializing to 101 bytes | `[{ pointer: '/targets/0/selectors', code: 'too-large' }]` |
| too many refs | chain with 3 members | `[{ pointer: '/refs', code: 'too-many' }]` |
| reports every violation | body 101 bytes and 3 targets | two errors, in field order |

Env spec: defaults `LIMIT_BATCH_ITEMS: 1000`, `LIMIT_BODY_BYTES: 65536`, `LIMIT_TARGETS: 100`, `LIMIT_SELECTORS_PER_TARGET: 50`, `LIMIT_SELECTOR_BYTES: 65536`, `LIMIT_REFS: 1000`, `MAX_REQUEST_BYTES: '10mb'` (add them to the `fills in defaults` expectation); `LIMIT_TARGETS: '0'` is rejected.

`annotations-limits.int.spec.ts` (defaults):
- a span with 100 targets → 201; with 101 → 422, `errors[0].pointer === '/targets'`
- a body of exactly 65,536 serialized bytes → 201; one byte more → 422 `/body`
- a PATCH that grows the body past the limit → 422 `/body` (the merged result is checked)
- a request body over 10 MB (a 11 MB string in `body`) → 413, `content-type` `application/problem+json`, `title` `Content Too Large`

- [ ] **Step 2: Run to see them fail** — `pnpm nx run-many -t test integration -p ms-annotation-backend`.

- [ ] **Step 3: Implement** `limits.ts` (pure), the env entries, `Problems.overLimit`, a call `this.assertWithinLimits(input)` at the start of `create` and inside `replace` (before `checkRefs`), and the body-parser limit from config in `configureApp` (`app.get(ConfigService)`; the parser's 413 already maps to an RFC 9457 problem through `toProblemDetails`).

- [ ] **Step 4: Run to see them pass** — `pnpm nx run-many -t test integration lint typecheck -p ms-annotation-backend`.

- [ ] **Step 5: Commit** — `feat(ms-annotation): enforce the D34 limits on every write`.

### Task 3.2: A create core that runs inside a given transaction

**Why:** The batch runs many creates in one transaction. Today `create` owns its
transaction and catches `P2002`/`P2003` outside it. This task extracts the part that
belongs inside a transaction (idempotent match, limits, ref checks, insert, tombstone
re-check) into one method, and turns the database errors into the same problems in one
place, so the single endpoint and every batch item behave identically. No behaviour
change: the existing suite is the test.

**Files:**
- Modify: `<app>/src/annotations/annotations.service.ts`

**Interfaces:**
- Produces:
  - `type CreateOutcome = { annotation: Annotation; created: boolean }`
  - private `createIn(db: Db, input: CreateAnnotationInput, user: string): Promise<CreateOutcome>` — authorization, limits, D32 match (with `db`), `checkRefs`, insert, tombstone re-check; throws `ProblemException`s
  - private `explainWriteError(error: unknown, input: CreateAnnotationInput): Promise<ProblemException | CreateOutcome | null>` — after a `P2002` on a client id: the D32 match (→ outcome or `annotation-exists`/`annotation-id-deleted`); after a `P2003`: `refsGoneProblem`; else null
  - `create(input, user)` = `transaction(db => createIn(db, input, user))`, on error `explainWriteError`; same results as before

- [ ] **Step 1: Refactor** `create` into `createIn` + `explainWriteError`. `repository.findById`/`isTombstoned` already take an optional `db`; pass it.
- [ ] **Step 2: Run the whole suite** — `pnpm nx run-many -t test integration lint typecheck -p ms-annotation-backend`. Expected: all green, unchanged (the client-id race tests and the ref race test cover both error paths).
- [ ] **Step 3: Commit** — `refactor(ms-annotation): create core that runs inside a given transaction`.

### Task 3.3: `POST /annotations:batch`

**Why:** ML output and imports write thousands of annotations; one request per annotation
is slow and leaves half-done runs on failure. The batch runs `createIn` for each item, in
order, inside one transaction, each in a savepoint (P3-4): a failing item is rolled back to
its savepoint and reported with the problem the single endpoint would give; the valid items
commit together at the end. Items are validated one by one (a single bad item doesn't turn
the request into a 422), and a re-sent batch is safe thanks to client ids (D32).

**Files:**
- Modify: `libs/contracts/src/lib/ms-annotation/` — create `batch.ts`, `batch.spec.ts`; export from `index.ts`
- Modify: `<app>/src/annotations/{annotations.controller.ts, annotations.service.ts, annotation.repository.ts, annotation.dto.ts, problems.ts}`
- Create: `<app>/test/annotations-batch.int.spec.ts`

**Interfaces:**
- Consumes: `createIn`, `explainWriteError` (Task 3.2), `checkLimits` (Task 3.1), `toProblemDetails` (`../common`).
- Produces:
  - contracts: `batchRequestSchema = z.strictObject({ items: z.array(z.unknown()).min(1) })` (items are parsed one by one by the service; the item count limit is config, checked by the service → 413), `batchItemResultSchema` (`index`, `status: 'created' | 'exists' | 'failed'`, `id?`, `revision?`, `problem?: looseObject({ type, title, status })`), `batchResponseSchema = { results: batchItemResultSchema[] }`, types `BatchRequest`, `BatchItemResult`, `BatchResponse`
  - repository: `savepoint(db: Db, name: string)`, `releaseSavepoint(db, name)`, `rollbackToSavepoint(db, name)` (raw SQL; `name` is a fixed identifier, never user input)
  - service: `batch(items: unknown[], user: string): Promise<BatchResponse>`; `Problems.tooManyItems(count, max)` — 413, type `too-many-items`
  - controller: `@Post` on `annotations:batch` (P3-7), `@HttpCode(200)`, body `BatchRequestDto`, `@ApiOkResponse` with the batch response DTO

- [ ] **Step 1: Write the failing tests**

`batch.spec.ts`: `batchRequestSchema` rejects `{ items: [] }` and `{}`; accepts `{ items: [{}] }` (items are validated later, per item).

`annotations-batch.int.spec.ts` (helpers: `batch(items) = http().post('/annotations:batch').send({ items })`, spans/relations from the fixtures, client ids from a small `uuid(n)` helper giving `0199b0a0-0000-7000-8000-<n padded>`):
- **mixed results, in order:** `[valid span (id 1), invalid span (status 'Bad'), span with id of an existing annotation and same content, span with id of an existing annotation and different content]` → 200; statuses `['created', 'failed', 'exists', 'failed']`; result 1's `problem` has `type` `urn:annophis:problem:validation-failed` and `errors[0].pointer === '/status'`; result 3's problem `type` `…annotation-exists` with `currentRevision`; `GET` of item 0 → 200; nothing written for item 1
- **relations to earlier items:** `[span a (id 10), span b (id 11), relation a→b]` → all `created`; the relation's refs point at 10 and 11
- **forward ref and ref to a failed item:** `[relation c→d (ids 20, 21), span c (id 20), span d (id 21)]` → relation `failed` with `ref-not-found` at `/refs/0/annotationId`, spans `created`; `[invalid span e (id 30), relation e→a]` → `failed`, `failed` (`ref-not-found`), and no annotation `e` exists (Review Focus 2)
- **re-sending after a partial success:** send the mixed batch again with item 1 fixed → `['exists', 'created', 'exists', 'failed']`, item 0's revision still 1 (Review Focus 3)
- **pointer and index of a late item:** 25 valid spans with item 21's body containing a NUL → result 21 `failed` with pointer `/body/n`, the 24 others `created` (Review Focus 4)
- **a database error on one item doesn't abort the batch:** spy `repository.insert` to reject once with a Prisma `P2002` for item 1's client id while item 1's id was meanwhile created with the same content by "another writer" (create it first through the single endpoint, then make the pre-check miss it with a spied `findById` returning null once) → item 1 `exists`, items 0 and 2 `created` (Review Focus 1). Same with `P2003`: item 1 a relation to a span deleted meanwhile (spied `findRefTargets`) → item 1 `failed` `ref-not-found`, others `created`
- **limits:** 1000 valid spans → 200, 1000 `created`; 1001 items → 413 problem `…too-many-items`; an empty `items` → 422
- **authentication:** without a token → 401 (the guard covers the new route)

- [ ] **Step 2: Run to see them fail** — `pnpm nx run-many -t test integration -p ms-annotation-backend contracts`.

- [ ] **Step 3: Implement**
  - Route: register `annotations:batch` with the colon escaped (`'annotations\\:batch'` on a controller without prefix, or the escaped segment on the existing controller). Check with the test before going further; if Express 5's router refuses it, use `annotations/batch` and record a ruling (P3-7).
  - `batch(items, user)`: `items.length > LIMIT_BATCH_ITEMS` → `Problems.tooManyItems`. Then one `repository.transaction(async (db) => …)` over the items in order: `savepoint(db, 'item')`; parse with `createAnnotationSchema.safeParse` (failure → `ZodValidationException` problem), then `createIn(db, parsed, user)`; on success `releaseSavepoint` and push `created`/`exists` with `id` and `revision`; on any error `rollbackToSavepoint`, then `explainWriteError` (an outcome → `exists`; a problem → `failed`), any other `ProblemException`/`ZodValidationException` → `failed` with `toProblemDetails(error)` minus `instance`; anything else rethrows (the whole batch fails, Global Constraints).
  - A savepoint name can be reused after `RELEASE`/`ROLLBACK TO` (PostgreSQL); one name is enough because items run sequentially.
  - The transaction needs a longer timeout than Prisma's default (5 s) for 1000 items: pass `{ timeout: 60_000, maxWait: 10_000 }` through `repository.transaction` (add an optional options parameter).

- [ ] **Step 4: Run to see them pass** — `pnpm nx run-many -t test integration lint typecheck -p ms-annotation-backend contracts`.

- [ ] **Step 5: Commit** — `feat(ms-annotation): add POST /annotations:batch`.

### Task 3.4: Batch load check, API reference, notes

**Why:** Design §8 lists "a batch of 1000 annotations" among the load checks; the numbers
tell ML-hub and import authors what to expect. The design's reference sections (§4 filters
and endpoints, §7 errors) also need to catch up with phases 2 and 3, since the phase 2
review found them stale; they are what the editor and jobs teams read.

**Files:**
- Create: `<app>/test/load/batch.load.spec.ts`
- Modify: `docs/annotation-storage/annotation-storage-design.md` (§4 list-filter table and "at least one of" sentence: add `refTarget`; §4 batch row and limits table: P3-1…P3-6; §7: 400 `invalid-parameters`, 413 `too-many-items`, 422 limit codes; implementation notes phase 3), `apps/ms-annotation/README.md` (batch, limits, env)

- [ ] **Step 1: Write the load check** — through the HTTP API: a batch of 1000 spans with client ids (budget 10 s), the same batch again (all `exists`, budget 10 s), and a batch of 500 spans plus 500 relations between them (budget 15 s). Print the timings (`console.table`).
- [ ] **Step 2: Run it** — `pnpm nx run ms-annotation-backend:load-check`. Expected: passes; record the timings. If a budget fails, record the numbers and raise it with the user rather than loosening it.
- [ ] **Step 3: Docs** — the design reference sections and implementation notes (P3-1…P3-7, measured timings), the README.
- [ ] **Step 4: Run everything** — `pnpm nx run-many -t lint typecheck test build --exclude=e2e`, `pnpm nx run ms-annotation-backend:integration`, `pnpm nx run ms-annotation-backend:load-check`.
- [ ] **Step 5: Commit** — `test(ms-annotation): batch load check, API reference and phase 3 notes`.

---

## Self-review

- **Spec coverage (phase 3 of the roadmap):** `POST /annotations:batch` (≤ 1000 items, per-item results, valid items together) ✓ 3.3; client ids in batches (D32: `exists`, conflicts) ✓ 3.3; size limits → 413/422 (D34) ✓ 3.1 (+ item count in 3.3); batch load check (§8) ✓ 3.4. Not here: `replaces` / bulk delete (jobs-service O13, postponed), layer schemas (phase 4), events (phase 5).
- **Type consistency:** `Limits`, `LimitError`, `checkLimits`, `limitsFrom`, `CreateOutcome`, `createIn`, `explainWriteError`, `batch`, `BatchRequest`/`BatchItemResult`/`BatchResponse`, `Problems.overLimit/tooManyItems`, `savepoint`/`releaseSavepoint`/`rollbackToSavepoint` are defined once.
- **Review Focus:** 1 → 3.3 (P2002 and P2003 cases); 2 → 3.3; 3 → 3.3; 4 → 3.3; 5 → 3.1 + 3.3.

## Execution handoff

Same branch, same executor setup as phases 0–2. After this phase: push the branch and open
the PR (with the `rm -rf var/pgdata` note for Postgres 18), after the user confirms.
