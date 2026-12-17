# Annophis — agent guide

Entry point for every coding agent (Claude, Codex, Copilot, Cursor). `CLAUDE.md` only imports this file.

Architecture diagrams (Mermaid): [docs/](docs/README.md): overview, admin gateway, events, auth.

## Layout

```
apps/<svc>/                one crouton project per service
  crouton.json             resource/data-source dirs for this service
  crouton-backend/         NestJS (crouton-api)
  crouton-frontend/        gateway only: the single admin UI (crouton-vue) for every service
  prisma/default/          schema.prisma + prisma.config.ts
  .env.example             copy to .env
libs/<lib>/                shared TypeScript, imported as @annophis/<lib>
generated/<svc>/default/   Prisma client + Zod types. NEVER edit by hand.
docker/                    infra init files (postgres, keycloak)
docs/                      architecture docs + one folder per service/lib (see Docs below)
compose.yml                `docker compose up` starts everything
```

- An app goes in `apps/`. Shared logic goes in `libs/`. Generated code goes in `generated/`. There is nothing else.
- **Exception: `apps/ms-annotation/` is not a crouton project.** It is a plain NestJS app in `backend/` (Nx project `ms-annotation-backend`, built with tsup + SWC), with hand-written SQL migrations in `prisma/migrations` and its Prisma client in `generated/ms-annotation/prisma`. It has no message bus yet. See `apps/ms-annotation/README.md` and `docs/ms-annotation-storage/`.
- Regenerate code with `pnpm crouton update resources --project apps/<svc>`. Add `--skip-pull` to run without a DB.

## Docs

- This repo is the only copy of the design docs. Edit them here, in the same PR as the code they describe.
- Platform-wide docs sit directly in `docs/`. Each service or library gets `docs/<name>/`, named exactly like its folder in `apps/` or `libs/`. Ideas that aren't a service yet go in `docs/ideas/`, background material in `docs/reference/`. Add a new folder to the index in `docs/README.md`.
- In a service folder: one main design, `<topic>-design.md`; `decision-log.md`; `plans/YYYY-MM-DD-<topic>.md`; `archive/` for what no longer applies. Other docs get a short kebab-case name for what they cover.
- No separate spec for a change to an existing service: update its design and decision log. A design for something new starts in `docs/ideas/`. Don't use `docs/superpowers/`.
- Every doc starts with `**Status:** <value> · **Last updated:** YYYY-MM-DD`. Values: Idea, Proposal, Draft, Approved, Decided, Executed (#PR), Postponed, Superseded by <doc or D-number>, Archived. Change the status, don't move the file (except to `archive/`).
- Decision log: entries `D<n>`, numbered on, never reused, status Decided, Postponed, Superseded or Open; a superseded entry stays and says what replaced it. Until a service has its own log, its decisions go in `ms-annotation-storage/decision-log.md`.
- Issue texts are never committed: publish them with `gh issue create` and link the issue number from the docs.

## Module boundaries (enforced by lint)

Each project has one `scope:*` tag and one `type:*` tag. The constraints live in the root `eslint.config.mjs`.

| Tag | May depend on |
|---|---|
| `scope:backend` | `scope:backend`, `scope:shared` (no Vue) |
| `scope:frontend` | `scope:frontend`, `scope:shared` (no NestJS, Prisma or NATS) |
| `scope:shared` | `scope:shared` only (framework-free: TypeScript and Zod) |
| `type:app` | `type:lib`, `type:generated` (never another app) |
| `type:lib` | `type:lib` only (never an app or generated code) |
| `type:generated` | nothing |
| `scope:e2e` + `type:e2e` | `scope:shared` libs only (`apps/e2e`) |

Use the `annophis-lib` skill to pick the right lib kind.

## Rules

- **Service boundaries.** A service owns its Postgres schema (`?schema=<svc>`). It never reads another service's schema. Services talk to each other via REST or bus events only.
- **Contracts are the single source of truth.** REST DTOs and event schemas (Zod) live in `libs/contracts/<svc>/`. Every schema has fixture payloads in a test.
- **The message bus is opt-in.** Every service may publish and listen on the bus; nothing is published implicitly; a service without the bus doesn't connect to NATS. No service uses the bus yet.
- **The admin UIs are internal tools.** They sit behind Keycloak with the `admin` role and are never exposed publicly.
- Code style: TypeScript strict, `type` over `interface`, arrow functions, `import type` for type-only imports.
- Commit messages follow Conventional Commits.

## Admin UIs (internal only)

- **One admin UI:** `http://localhost:6200` (the gateway's crouton frontend) is the only frontend. Services have no frontend of their own.
- **Login:** one Keycloak login at the gateway (server-side flow, confidential `annophis-gateway` client) gives a crouton session token. The gateway is the only service with an auth-provider; it mints a short-lived `X-Internal-Token` for each proxied request. Every service's crouton CRUD routes use `InternalAdminGuard` (configured via `CroutonApiModule`'s `security` option) to verify that token and require the `admin` role. The OIDC `state` for that redirect lives in an `express-session` stored in Postgres (`gateway.session`), so several gateway replicas can share it.
- **Gateway facade** (`apps/gateway/crouton-backend/src/admin-facade.ts`):
  - `GET /_app/layout` merges the gateway's sidebar with one group per service. Leaf ids become `<svc>.<id>` and routes `<svc>/<route>` (`merge-layouts.ts`); services are listed only for admins.
  - `/<svc>/*` is reverse-proxied to that service with the prefix stripped. `Authorization` stays for the gateway's own crouton routes; a fresh `X-Internal-Token` (aud = the service, roles from the session) is attached for the service's admin and domain guards.
  - Each service sets `baseUrl: '/<svc>'` in `CroutonApiModule.forResourceDir`, so its CRUD/relation URIs carry the prefix.
  - The service list (name, sidebar title, port) lives in `apps/gateway/crouton-backend/src/services.ts`. URLs come from `ANNOPHIS_<SVC>_URL`, else `localhost:<port>`.
  - `GET /health/services` gives the health of the whole stack (503 when any service is down or reports its bus as disconnected).
- **Not public:** admin writes go straight to the database, so never expose the admin UIs publicly.
- **Keycloak hostname:** set `KEYCLOAK_URL=http://keycloak.localhost:6480` on the gateway (the only service that talks to Keycloak). `*.localhost` is loopback for browsers and Node, and Keycloak has that network alias inside Docker, so the token issuer matches what the browser sees.

## Commands

```sh
pnpm install
pnpm nx run-many -t lint typecheck test build
pnpm nx affected -t lint typecheck test build --base=origin/main
pnpm nx run <svc>-backend:serve
docker compose up
pnpm nx run e2e:contract   # provider contract tests against the running stack
pnpm nx e2e e2e            # Playwright browser flows, against the running stack
pnpm nx run events:integration  # EventBus against real NATS
pnpm nx run ms-annotation-backend:integration  # annotation storage against a throwaway Postgres (Testcontainers)
pnpm nx run ms-annotation-backend:load-check   # relations load check (seeded Postgres, timings and query plans)
```

## MCP servers (`.mcp.json`)

| Server | What for | Needs |
|---|---|---|
| `nx-mcp` | workspace graph, projects, targets, generators | nothing (runs via `npx`) |
| `prisma` | migrations and schema of a service's database | `pnpm install` |
| `auto` | GhentCDH IT inventory: where Annophis runs, domains, healthchecks, Nomad/Caddy deploy config | the `auto` binary (`curl -fsSL https://raw.githubusercontent.com/GhentCDH/auto/main/scripts/install.sh \| sh`), then `auto login --url <server>` and `auto token create "claude" --save` |

## Skills (`.claude/skills/`)

Plain markdown; any agent can read them.

| Skill | Use when |
|---|---|
| `crouton` | changing `resource.json`, `data-source.json` or `crouton.json` (synced by crouton, tracked in `.crouton/agent-files.json`) |
| `annophis-add-service` | adding a new service under `apps/` |
| `annophis-lib` | adding a shared lib under `libs/` |
| `annophis-contract` | adding or changing a DTO or event schema |
| `annophis-events` | publishing or subscribing to bus events (opt-in) |
| `annophis-service-auth` | protecting endpoints, calling another service, debugging 401s |
| `annophis-e2e` | Playwright tests in `apps/e2e` against the running stack |

## Libs

| Lib | Tags | Holds |
|---|---|---|
| `@annophis/domain-types` | shared | Zod primitives: `TextUrn`, `TextSelector` (NFC code points), `AbsoluteUri`, W3C `Annotation` |
| `@annophis/contracts` | shared | REST DTOs and event schemas per service (incl. the `ms-annotation` API schemas); the single source of truth |
| `@annophis/events` | backend | Opt-in toolbox, used by no service now: `EventBus` (NATS JetStream), `withEntityEvents()` and the outbox relay |
| `@annophis/service-auth` | backend | `ServiceAuthGuard`, `InternalAdminGuard`, `@Public()` |
| `@annophis/service-kit` | backend | `AnnophisServiceModule.forRoot(...)`: `/health`, `/hello`, global guard (no bus) |
| `@annophis/testing` | backend | test helpers, including `createEventBusMock()` |

## Ports

Annophis owns fixed port ranges so it can run next to other local projects (which use 3000/4200/5432/8080 and friends). **Always pick new ports inside these ranges and keep the suffix per service the same across ranges.**

| Range | Use |
|---|---|
| 6100–6199 | service backends (`BACKEND_PORT`) |
| 6200–6299 | frontends: the gateway admin UI (6200); reserved for future UIs |
| 6400–6499 | infra host ports |

| Service | Backend | Frontend |
|---|---|---|
| gateway | 6100 | 6200 (the admin UI for all services) |
| ms-projects | 6101 | — |
| ms-corpora | 6102 | — |
| ms-annotation | 6103 | — |
| ms-metadata | 6104 | — |
| text-service-1 | 6110 | — |
| text-service-2 | 6111 | — |
| ml-adapter | 6120 | — |

| Infra | Host port | Inside Docker |
|---|---|---|
| Postgres (DB `annophis`) | 6432 | `postgres:5432` |
| NATS | 6422 | `nats:4222` |
| NATS monitoring | 6482 | `nats:8222` |
| Keycloak (realm `annophis`) | 6480 | `keycloak.localhost:6480` (same port inside and out) |

The next free suffixes are `x05`–`x09` for domain `ms-*` services, `x12`+ for text services and `x21`+ for adapters.

Each service uses Postgres schema `<svc>` with `-` replaced by `_`, owned by a user of the same name (password `dev`). `docker/init-data/01-schemas.sql` creates them. Inside Docker, the compose files override `DATABASE_URL` to use the `postgres` host; `.env` uses `localhost` for `pnpm dev`.

**Root agent files (GhentCDH/crouton#690).** `.claude/skills/crouton`, `.cursor/rules/crouton.mdc` and the crouton block below are written by crouton. They name *one* project's paths. For any service, read `apps/<svc>/crouton.json` for its resources and data-sources dirs.

<!-- crouton configuration start -->
<!-- Leave the start & end comments to automatically receive updates. -->
# crouton
- Resources live in `apps/gateway/crouton-backend/src/app/resources`, data sources in `apps/gateway/crouton-backend/src/app/data-sources` (see `crouton.json`).
- Use the `crouton` skill for any resource/datasource change.
- After editing any `resource.json` or `crouton.json`, run `crouton validate`.
- Docs for the installed version: `node_modules/@ghentcdh/crouton-cli/agent-docs/README.md`
<!-- crouton configuration end -->
