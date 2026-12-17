# Make the message bus optional (issue #27) — Implementation Plan

> **Status (2026-12-15):** executed and merged: PR [#31](https://github.com/GhentCDH/annophis/pull/31) squash-merged into main (bd7a658), #27 closed; deferred items in issue [#30](https://github.com/GhentCDH/annophis/issues/30); "After the PR is merged" below is done (2026-12-15: #29 rebased and force-pushed as 3fb0e1c). Reviewed, review points applied. Decisions: no service uses the bus after this PR; outbox tables dropped (except the ms-annotation stub's, which #29 drops); opt-in events module and start-without-NATS deferred to storage phase 5. Merge order: this PR first, then rebase #29 (#29's `e2e` and smoke checks fail until this lands).
> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

## Context

On `main`, every Annophis service needs NATS: `AnnophisServiceModule.forRoot()` always provides `EventBus`, `OutboxRelay` and `HelloListener`, every Prisma client is wrapped in `withEntityEvents`, every service `depends_on: nats`, and the gateway's stack health requires `bus === true` from every service. That came from an early assumption that turned out wrong. The decided rule is: **every service may publish and listen on the bus; nothing is implicit; a service without the bus doesn't connect to NATS and is healthy without it.**

Decision for this PR (2026-12-15): **no service uses the bus after it.** Storage phase 5 makes `ms-annotation` the first real user (CloudEvents, its own outbox, a minimal bus interface; #28). So this PR removes the dependency and the implicit entity events. It does not build opt-in wiring: phase 5 builds that in the new CloudEvents library (decision-log D42).

Why fix it before merging #29: #29's `ms-annotation` reports `{service, status}` without `bus` and has no `/hello`, so today the gateway's `/health/services`, the e2e health and contract tests and the `compose.prod.yml` smoke test fail for it.

**Goal:** every service starts, passes `/health` and the e2e suite with NATS stopped; `/api/health/services` is 200 for services without a bus; no doc says every write produces an event.

**Architecture:** `@annophis/service-kit` no longer imports `@annophis/events`. `libs/events` stays as is, unused by any service (EventBus, `withEntityEvents`, `relayOutbox`, its unit and NATS integration tests). Storage phase 5 does not replace it: the CloudEvents bus (#28) is a new library next to it, so both can be tried side by side. Health reports `bus` only when a service has one, and the gateway treats a missing `bus` as fine.

**Tech stack:** Nx 24, NestJS 12, Prisma 7 + crouton, Vitest, Playwright, docker compose, Nomad (jinja templates).

**Spec:** GitHub issue [#27](https://github.com/GhentCDH/annophis/issues/27).

**Repo / branch:** `/home/flamsens/Code/annophis`, branch `fix/bus-optional` from `origin/main` (not from `feat/ms-annotation-storage`). Conventional Commits. The PR closes #27 only after the deferred items are tracked on GitHub (Task 6 Step 5).

## Global constraints

- `HealthResponse` = `{ service: string, status: 'ok', bus?: boolean }`; `bus` is present only for a service that uses the bus.
- Gateway: a service is degraded on `status !== 'ok'`, `bus === false` or crouton errors. A missing `bus` is healthy.
- Explicit `@Inject(...)` tokens in Nest code (repo convention).
- Keep NATS itself in `compose.infra.yml`, `compose.prod.yml` and the Nomad job: phase 5 needs it, and `events:integration` runs against it in CI. Only the services' dependency on it goes.

## Deviations from the issue's scope (say so in the PR description)

- **No opt-in events module and no `waitOnFirstConnect` fix now.** No service would use them, so they would be untested wiring, and phase 5 builds the opt-in wiring in the new CloudEvents library anyway. Both are already in the roadmap's phase 5 row as requirements ("starts with NATS down; outbox drains when NATS is back"). Acceptance criterion 2 of #27 moves with them.
- **`withEntityEvents` is removed from every service, `ms-projects` included**, and the `outbox` tables are dropped. The tables only hold events nobody consumed. Exception: the `ms-annotation` stub keeps its Prisma files (and its `outbox` table) in this PR, because #29 deletes the stub and moves its migrations to `apps/ms-annotation/prisma/migrations/`; #29 drops the table there.
- **`/hello` stays as a bus-free guarded sample route.** `HelloListener` and `HelloEvent` are deleted: phase 5 brings the CloudEvents envelope.

## Review focus

1. **Deployed databases:** the drop migration runs through `prisma migrate deploy` on tst/qas/prd. It must be `DROP TABLE IF EXISTS "outbox";`, so it can't fail on a schema where the table is already gone. (No `v*` tag exists yet, so no release images were ever published and no deployed DB should have these tables; `IF EXISTS` keeps it safe either way.) Not for the `ms-annotation` stub (see Deviations).
2. **Gateway status page with no `bus` field:** it must show "not used", not a warning "disconnected" badge (`SystemStatus.vue`).
3. **A service whose bus is down (`bus: false`)** still makes the stack degraded. Keep that row in `service-health.spec.ts`.
4. **Startup without NATS:** service-kit no longer imports `@annophis/events`, so nothing connects to NATS at boot. The service-kit module test (run with `NATS_URL` unset) shows the module boots without the bus; CI's e2e job runs the whole stack with NATS stopped (Task 4).
5. **Leftover `@annophis/events` imports in apps** would keep the dependency silently. Check with `git grep "@annophis/events" apps libs/service-kit` (expect no hits). `libs/testing` (`createEventBusMock`, no users) keeps its import on purpose: it stays with the `libs/events` toolbox.

---

### Task 1: service-kit without a bus (+ health contract)

**Files:**
- Modify: `libs/service-kit/src/lib/annophis-service.module.ts`
- Create: `libs/service-kit/src/lib/annophis-service.module.spec.ts`
- Modify: `libs/contracts/src/lib/service-kit/service-kit.ts` and `service-kit.spec.ts`
- Modify: `libs/contracts/src/lib/events.ts` and `events.spec.ts` (delete `HelloEvent`; keep `eventEnvelope` and `EntityChangedEvent`, which `libs/events` still uses)
- Modify: `libs/service-kit/README.md` (what the module provides now)

**Interfaces:**
- Produces: `AnnophisServiceModule.forRoot(opts?: { service?: string }): DynamicModule`, which provides `HealthController` (`GET /health` → `{ service, status: 'ok' }`, `GET /hello` → `{ service, caller }`) and `ServiceAuthGuard`, and exports `ServiceAuthGuard`. It throws when neither `opts.service` nor `SERVICE_NAME` is set (unchanged). It takes a local `SERVICE_OPTIONS` token in place of `EVENTS_OPTIONS`.
- Produces: `HealthResponse` with `bus: z.boolean().optional()`; `HelloResponse = { service, caller: Caller.nullable() }` (no `sent`).

- [ ] **Step 1: Write the failing tests.** In `annophis-service.module.spec.ts`, with `NATS_URL` deleted from `process.env`, build `AnnophisServiceModule.forRoot({ service: 'svc-test' })` with `Test.createTestingModule` (`@nestjs/testing`, already a root dev dependency). This is the repo's first Nest testing-module test:
  - Start the file with `import 'reflect-metadata';`. Vitest compiles with esbuild, which emits no decorator metadata, so every constructor parameter needs its explicit `@Inject(...)` token (the new `SERVICE_OPTIONS` included).
  - `supertest` is not installed. Use `const app = moduleRef.createNestApplication(); await app.listen(0);` and `fetch(\`${await app.getUrl()}/health\`)`; close the app in `afterAll`. (`@nestjs/platform-express` is a root dependency.)
  - `GET /health` → 200, body `toEqual({ service: 'svc-test', status: 'ok' })`.
  - `GET /hello` with `vi.stubEnv('SERVICE_AUTH', 'off')` → 200, body `toEqual({ service: 'svc-test', caller: null })`. The guard returns before it sets `req.caller` when auth is off (`service-auth.guard.ts:27`).
  - `forRoot()` without `SERVICE_NAME` throws `/SERVICE_NAME/`.

  In `service-kit.spec.ts`: `HealthResponse.parse({ service: 'x', status: 'ok' })` succeeds; with `bus: true` it succeeds too; `HelloResponse` parses `{ service, caller }`.
- [ ] **Step 2:** `pnpm nx test service-kit` and `pnpm nx test contracts`. Expect failures: `/health` has `bus`, the module needs NATS, `HelloResponse` requires `sent`. If service-kit has no `test` target yet, check `nx show project service-kit` (vitest.config.mts exists, so the plugin should infer one).
- [ ] **Step 3: Implement.** Remove `EventBus`, `OutboxRelay`, `HelloListener` and every `@annophis/events` import from the module; `/hello` returns `{ service, caller: req.caller ?? null }`. Update the contract schemas and delete `HelloEvent`. (`libs/service-kit` has no `package.json`; the dependency on `libs/events` exists only through the import, so removing the import removes it from the Nx graph.) The gateway's `ServiceHealth` contract (`libs/contracts/src/lib/gateway/health-services.ts`) already has `bus` optional: no change.
- [ ] **Step 4:** both test targets pass; `pnpm nx run-many -t typecheck,lint -p service-kit contracts`.
- [ ] **Step 5:** commit `fix(service-kit): health and /hello without the message bus`.

### Task 2: gateway health accepts services without a bus

**Files:**
- Modify: `apps/gateway/crouton-backend/src/service-health.ts:34-38` (rule + doc comments "on the bus")
- Modify: `apps/gateway/crouton-backend/src/service-health.spec.ts`
- Modify: `apps/gateway/crouton-frontend/src/pages/SystemStatus.vue:22-36`

- [ ] **Step 1: Failing test.** Add a row `${[{ service: 'a', status: 'ok' }]} | ${'ok'}` and keep the `bus: false → degraded` row.
- [ ] **Step 2:** `pnpm nx test gateway-backend` (check the project name with `nx show projects`) → the new row fails.
- [ ] **Step 3:** `aggregateHealth`: `s.status === 'ok' && s.bus !== false && s.crouton?.summary.ok !== false`. In `SystemStatus.vue`, three states: `true` → "connected" (success), `false` → "disconnected" (warning), `undefined` → "not used" (plain badge).
- [ ] **Step 4:** test passes; `typecheck`/`lint` for gateway backend and frontend.
- [ ] **Step 5:** commit `fix(gateway): a service without a bus is healthy`.

### Task 3: services stop using the bus and drop their outbox

The same pattern for every crouton service: `gateway`, `ms-projects`, `ms-corpora`, `ms-metadata`, `text-service-1`, `text-service-2`, `ml-adapter`. The `ms-annotation` stub gets the code changes only (see below).

**Files (per service, e.g. ms-corpora):**
- Modify: `apps/<svc>/crouton-backend/src/app/data-sources/default/index.ts`: plain `new PrismaClient({ adapter })`, no `withEntityEvents`, no comment about events
- Modify: `apps/<svc>/crouton-backend/src/app/app.module.ts`: comment on `AnnophisServiceModule.forRoot()` becomes "after ConfigModule: needs SERVICE_NAME; adds /health, /hello (ServiceAuthGuard is opt-in)"
- Modify: `apps/<svc>/prisma/default/schema.prisma`: remove `model Outbox` and its doc comment
- Modify: `apps/<svc>/crouton-backend/src/app/data-sources/default/data-source.json`: remove `"outbox"` from `excludeTables` (drop the key when the list becomes empty; the **gateway keeps `"session"`**)
- Create: `apps/<svc>/prisma/default/migrations/20261215000000_drop_outbox/migration.sql`: `DROP TABLE IF EXISTS "outbox";`
- Modify: `apps/<svc>/.env.example`: remove `NATS_URL`
- Modify: `apps/<svc>/crouton-backend/package.json`: remove `@nats-io/jetstream` and `@nats-io/transport-node`
- Modify: `pnpm-lock.yaml` (via `pnpm install`; CI installs with `--frozen-lockfile`). The root `package.json` keeps `@nats-io/*` for `libs/events`.

**`ms-annotation` stub (code only):** `index.ts`, `app.module.ts` comment, `.env.example` and `crouton-backend/package.json` as above. Leave `prisma/default/*` (schema, migrations) and `data-source.json` untouched: no drop migration. #29 deletes the stub; rebasing #29 then only hits modify/delete conflicts, resolved by keeping the deletion, and no migration gets lost. The stub has no models, so nothing writes to its `outbox` table in the meantime.

- [ ] **Step 1:** make the changes for all services, then `pnpm install` and check that the lockfile diff only removes `@nats-io/*` from the app importers.
- [ ] **Step 2:** regenerate clients: `pnpm crouton update resources --yes --skip-pull --project apps/<svc>` per service, as `e2e.yml` does. Then `pnpm nx run-many -t build,typecheck,lint`.
- [ ] **Step 3:** with the dev stack up (`compose.infra.yml`), per service (from `apps/<svc>`, with its `.env.example` loaded, as `e2e.yml` does):
  - `pnpm exec prisma migrate deploy --config prisma/default/prisma.config.ts`, then check `\dt <schema>.*` has no `outbox`.
  - No drift: `pnpm exec prisma migrate diff --from-config-datasource --to-schema prisma/default/schema.prisma --exit-code --config prisma/default/prisma.config.ts` exits 0. (flags checked against the repo's Prisma 7.10.1; `--exit-code` gives 0 for no diff, 2 for a diff. This avoids the shadow DB that `--from-migrations` needs.)
  - `IF EXISTS`: a second `migrate deploy` does nothing (the migration is recorded), so it tests nothing. Run the SQL directly on the schema that no longer has the table: `pnpm exec prisma db execute --file prisma/default/migrations/20261215000000_drop_outbox/migration.sql --config prisma/default/prisma.config.ts` must succeed.
- [ ] **Step 4:** `git grep -n "@annophis/events\|withEntityEvents\|NATS_URL" apps` → hits only in `apps/e2e` (handled in Task 5) and the `ms-annotation` stub's `schema.prisma` comment.
- [ ] **Step 5:** commit `fix: services no longer publish entity events or need NATS` (body: closes part of #27, drop migrations).

### Task 4: compose, Nomad, CI

**Files:**
- Modify: `compose.app.*.yml` (8 files): remove `nats` from `depends_on` and `NATS_URL` from `environment`; the gateway's health-check comment drops "and on the bus"
- Modify: `compose.prod.yml`: remove `depends_on: nats` from the `x-backend` anchor and the per-service blocks, remove `NATS_URL`; keep the `nats` service with a comment "used from storage phase 5 on"
- Modify: `deploy/nomad/annophis/job.nomad.hcl.j2`: remove `NATS_URL=nats://127.0.0.1:4222` from the app env; check comment "every service up"; keep the nats task (same comment)
- Modify: `docs/release-to-prod.md`: the `NATS_URL` row (~90), the diagram arrows `s1 & … & gw <-.-> nats` (~50), and the health line "up and connected to NATS" (~108)
- Modify: `.github/workflows/e2e.yml`: the e2e run must prove the goal, not just the manual check in Task 6. Start only `postgres keycloak` in "Start Postgres, NATS and Keycloak" (rename the step), run `e2e:contract` and `e2e` with NATS stopped, then add a step `docker compose up -d --wait nats` and run `events:integration` last. Keep the `nats` logs in the failure diagnostics.
- Check: `.github/workflows/docker-build.yml` smoke checks (`/api/ms-projects/hello 401` stays valid; `.status == "ok"` and 8 services hold)

- [ ] **Step 1:** make the changes; `docker compose -f compose.yml config -q` and `docker compose -f compose.prod.yml config -q` succeed.
- [ ] **Step 2:** the Nomad README has no render or validate command, so check the template itself: `grep -n NATS deploy/nomad/annophis/job.nomad.hcl.j2` → only the `nats` task and its comment.
- [ ] **Step 3:** commit `fix(deploy): services start without NATS` and `ci(e2e): run the stack without NATS`.

### Task 5: e2e and docs

**Files:**
- Modify: `apps/e2e/src/health.spec.ts`: test name "… is up"; body `toEqual({ service: name, status: 'ok' })`
- Modify: `apps/e2e/src/contract/services.contract.ts`: `/health` → `toMatchObject({ service: name })` and `expect(body.bus).toBeUndefined()`; `/hello` → `toMatchObject({ service: name, caller: { type: 'service' } })`
- Delete: `apps/e2e/src/events.spec.ts` (no service emits entity events any more; `libs/events` keeps its own unit and NATS integration tests)
- Modify: `AGENTS.md` (lines ~44-46 rule, ~60 health, ~105-107 lib table, ~140 `NATS_URL`), `docs/events.md` (rewrite: the rule, the bus is opt-in, no service uses it yet, `libs/events` stays available but no service uses it; storage phase 5 / #28 adds a CloudEvents library next to it; drop the hello smoke test), `docs/README.md` (~9, the events.md description "entity events from Prisma"), `docs/architecture.md` (~3 "events on the bus" as a way services talk: now opt-in; diagram nodes `kit`/`ds` and the `svc`/`bff` ↔ `nats` edges; table rows), `docs/admin-gateway.md` (~88-91), `libs/events/README.md`, `.claude/skills/annophis-events/SKILL.md` (opt-in, no automatic entity events; lines ~19-26 on the outbox, `OutboxRelay` and `createEventBusMock`), `.claude/skills/annophis-add-service/SKILL.md` (drop step 5's outbox and `withEntityEvents`, `NATS_URL` and `depends_on: nats`), `.claude/skills/annophis-contract/SKILL.md` (`/hello` wording), `.claude/skills/annophis-e2e/SKILL.md` (~19, if the CI order changed in Task 4)

- [ ] **Step 1:** update the specs and docs. Replace "every write stores its event" with the rule: *every service may publish and listen on the bus; nothing is published implicitly; a service without the bus doesn't connect to NATS.*
- [ ] **Step 2:** `git grep -niE "every (write|service).*(event|bus)|on the bus|connected to (nats|the bus)|outbox|withEntityEvents|HelloListener|hello event" -- AGENTS.md README.md docs .claude apps compose* deploy` → only intentional mentions (the `libs/events` toolbox, the `ms-annotation` stub's Prisma files).
- [ ] **Step 3:** commit `docs: the message bus is opt-in` and `test(e2e): services without a bus`.

### Task 6: verify against the acceptance criteria, open the PR

- [ ] **Step 1: unit/lint:** `pnpm nx run-many -t test,typecheck,lint,build` → all green.
- [ ] **Step 2: NATS stopped:** `docker compose -f compose.infra.yml stop nats`; `pnpm dev`; every `curl -s localhost:61xx/health` returns `{service, status:"ok"}`; `curl -i localhost:6200/api/health/services` → 200, `status: "ok"`; status page shows "not used".
- [ ] **Step 3: e2e with NATS stopped:** `pnpm nx run e2e:contract` and `pnpm nx e2e e2e` → green. Start NATS again; `pnpm nx run events:integration` → green (the library still works). Same order as the updated `e2e.yml`, which repeats this check on every PR.
- [ ] **Step 4: production smoke test** as the README's "Production images" section describes (`compose.prod.yml` + `compose.prod.smoke.yml`) → gateway healthy.
- [ ] **Step 5: track the deferred items, then open the PR.** Closing #27 as is would close it with acceptance criterion 2 and two scope items unmet, tracked only in this plans folder. First edit #27 to say those items moved, and open a follow-up issue for them (opt-in events module, `waitOnFirstConnect`, "starts with NATS down; outbox drains when NATS is back") or add them to #28. Then push `fix/bus-optional` and open the PR "fix: make the message bus optional" with `Closes #27`. Describe the deviations above (with the ms-annotation stub exception), tick the scope items it does, and link the follow-up issue. Watch CI (`ci.yml`, `e2e.yml`, `docker-build.yml`).

## After the PR is merged (not in this PR) — done 2026-12-15

- **Rebase #29** on main. The stub conflicts (`crouton-backend/*`, `compose.app.ms-annotation.yml`, `.env.example`) are modify/delete or small: keep #29's version (the deletion). This PR added no stub migration, so nothing is lost.
- **#29 drops the stub's table:** add `apps/ms-annotation/prisma/migrations/<timestamp after #29's last migration>_drop_stub_outbox/migration.sql` with `DROP TABLE IF EXISTS "outbox";`. Needed in any merge order: the stub created `ms_annotation.outbox` on every DB it ran on. No `v*` tag exists (checked 2026-12-15), so the stub was never released; if a release happens before #29 merges, its `_prisma_migrations` row `20261125000000_outbox` would stay without a local file, so then check that `prisma migrate deploy` accepts that (run it against a copy of such a DB).
- **#29's tests:** in `apps/e2e`, exclude `ms-annotation` from the `/hello` contract test (it has no `/hello`); its `/health` already matches. `health.int.spec.ts` can use plain `HealthResponse.parse` in place of `HealthResponse.omit({ bus: true })`.
- **Storage roadmap:** remove the "Dependency outside this plan" paragraph (line ~34). Phase 5 already lists the deferred items of #27; add a link to the follow-up issue there.
- Update memory `ms-annotation-branch-status`.
