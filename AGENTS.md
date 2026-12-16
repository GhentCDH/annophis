# Annophis — agent guide

Entry point for every coding agent (Claude, Codex, Copilot, Cursor). `CLAUDE.md` only imports this file.

Architecture diagrams (Mermaid): [docs/](docs/README.md): overview, events, release.

## Layout

```
apps/<svc>/                one project per service
  backend/                 NestJS
    src/app/prisma.ts      the service's Prisma client, Nest token PRISMA
  prisma/default/          schema.prisma + prisma.config.ts + migrations
  .env.example             copy to .env
libs/<lib>/                shared TypeScript, imported as @annophis/<lib>
generated/<svc>/default/   Prisma client (git-ignored). NEVER edit by hand.
docker/                    infra init files (postgres; keycloak realm, unused for now)
docs/                      architecture docs + Mermaid diagrams
compose.yml                `docker compose up` starts everything
```

- An app goes in `apps/`. Shared logic goes in `libs/`. Generated code goes in `generated/`. There is nothing else.
- Generate the Prisma clients with `pnpm prisma:generate`. `build`, `typecheck` and `serve` do it first (nx target `<svc>-backend:prisma-generate`, no DB needed).
- New migration: `pnpm --filter @<svc>/backend prisma:migrate` (needs the dev DB).
- **Exception: `apps/ms-annotation/`** has its own layout and does not use service-kit: a plain NestJS app in `backend/` (Nx project `ms-annotation-backend`) with its own config, health checks and problem details, hand-written SQL migrations in `prisma/migrations`, and its Prisma client in `generated/ms-annotation/prisma` (`@ms-annotation/prisma`). See `apps/ms-annotation/README.md` and `docs/annotation-storage/`.

## Module boundaries (enforced by lint)

Each project has one `scope:*` tag and one `type:*` tag. The constraints live in the root `eslint.config.mjs`.

| Tag                      | May depend on                                                |
| ------------------------ | ------------------------------------------------------------ |
| `scope:backend`          | `scope:backend`, `scope:shared` (no Vue)                     |
| `scope:frontend`         | `scope:frontend`, `scope:shared` (no NestJS, Prisma or NATS) |
| `scope:shared`           | `scope:shared` only (framework-free: TypeScript and Zod)     |
| `type:app`               | `type:lib` (never another app)                               |
| `type:lib`               | `type:lib` only (never an app)                               |
| `scope:e2e` + `type:e2e` | `scope:shared` libs only (`apps/e2e`)                        |

Use the `annophis-lib` skill to pick the right lib kind.

## Rules

- **Service boundaries.** A service owns its Postgres schema (`?schema=<svc>`). It never reads another service's schema. Services talk to each other via REST or bus events only.
- **Contracts are the single source of truth.** REST DTOs and event schemas (Zod) live in `libs/contracts/<svc>/`. Every schema has fixture payloads in a test.
- **The message bus is opt-in.** Every service may publish and listen on the bus; nothing is published implicitly; a service without the bus doesn't connect to NATS. No service uses the bus yet. See [docs/events.md](docs/events.md).
- **Service auth.** Every service route needs credentials (`ServiceAuthGuard`, `@annophis/service-auth`), except `@Public()` ones like `/health`: an `X-Api-Key` from `SERVICE_API_KEYS` (a service), or the gateway's `X-Internal-Token`, an HS256 JWT signed with `INTERNAL_JWT_SECRET` for one service that carries the user. The gateway adds its own key when it proxies. There is no user login yet, so the gateway sends no user tokens and anyone who reaches it can use every API: never expose it publicly.
- **Errors are RFC 9457 problem documents** (`application/problem+json`, `type` `urn:annophis:problem:<slug>` or `about:blank`). A bad body is a 422 `validation-failed` with JSON pointers, a bad query or path parameter a 400 `invalid-parameters`. service-kit does this for the services that use it; ms-annotation has its own implementation with the same shape.
- Code style: TypeScript strict, `type` over `interface`, arrow functions, `import type` for type-only imports.
- Commit messages follow Conventional Commits.

## Gateway

- **The only entry point.** `/<svc>/*` is proxied to that service with the prefix stripped (`service-proxy.ts`), e.g. `GET /ms-projects/projects`. The proxy sets `X-Api-Key` to the gateway's own `SERVICE_API_KEY` and drops any key or `X-Internal-Token` the client sent. Clients never call a service directly; in production only the gateway is published. In dev the service ports stay open for debugging and the per-service contract tests.
- `GET /health/services` gives the health of the whole stack (503 when any service is down or reports its bus as disconnected; a service without a bus reports no `bus`).
- `/dev-ui/` (not when `NODE_ENV=production`): a throwaway test page for the ms-projects API, `apps/gateway/backend/dev-ui/index.html`. One HTML file with Vue, Tailwind and daisyUI from the CDN, no build step. It calls ms-projects and the text service through the gateway (`/ms-projects`, `/text-service`; `?api=` / `?texts=` override them). Texts are added to a corpus from the text service's catalog, and every text can be read in place. Replace it with a real Vue app on 62xx when we need one.
- The service list (name, port) lives in `apps/gateway/backend/src/services.ts`. URLs come from `ANNOPHIS_<SVC>_URL`, else `localhost:<port>`.

## Text service

- `apps/text-service` runs the Go [annophis-text-service](https://github.com/GhentCDH/annophis-text-service) from a pinned GitHub release (`Dockerfile.prod`: version + sha256). No Node code. To upgrade, change `TEXT_SERVICE_VERSION` and both checksums (from the release's `checksums.txt`).
- Read-only. Texts are `apps/text-service/data/txt/<namespace>/<work>.txt`, each non-empty line is `urn:cts:<namespace>:<work>.txtparsed:<line>`. Edits are picked up without a restart. CEX only works from a URL (`cex_source` in `config.json`).
- Reached through the gateway: `/text-service/texts`, `/text-service/texts/{urn}`, …; its own API docs are on `:6110/docs`. It has no `/health` (the gateway and the Docker healthcheck use `/texts`; its `/healthz` only checks the CEX URL), no bus and no API-key check.
- `pnpm dev` starts it with `docker compose up text-service` (nx target `text-service:serve`).

## Commands

```sh
pnpm install
pnpm nx run-many -t lint typecheck test build
pnpm nx affected -t lint typecheck test build --base=origin/main
pnpm nx run <svc>-backend:serve
docker compose up
pnpm nx run e2e:contract   # provider contract tests against the running stack
pnpm nx e2e e2e            # Playwright API tests, against the running stack
pnpm nx run events:integration  # EventBus against real NATS
pnpm nx run ms-annotation-backend:integration  # annotation storage against a throwaway Postgres (Testcontainers)
pnpm nx run ms-annotation-backend:load-check   # relations load check (seeded Postgres, timings and query plans)
```

## MCP servers (`.mcp.json`)

| Server   | What for                                                                                     | Needs                                                                                                                                                                                    |
| -------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `nx-mcp` | workspace graph, projects, targets, generators                                               | nothing (runs via `npx`)                                                                                                                                                                 |
| `prisma` | migrations and schema of a service's database                                                | `pnpm install`                                                                                                                                                                           |
| `auto`   | GhentCDH IT inventory: where Annophis runs, domains, healthchecks, Nomad/Caddy deploy config | the `auto` binary (`curl -fsSL https://raw.githubusercontent.com/GhentCDH/auto/main/scripts/install.sh \| sh`), then `auto login --url <server>` and `auto token create "claude" --save` |

## Skills (`.claude/skills/`)

Plain markdown; any agent can read them.

| Skill                  | Use when                                                 |
| ---------------------- | -------------------------------------------------------- |
| `annophis-add-service` | adding a new service under `apps/`                       |
| `annophis-lib`         | adding a shared lib under `libs/`                        |
| `annophis-contract`    | adding or changing a DTO or event schema                 |
| `annophis-events`      | publishing or subscribing to bus events (opt-in)         |
| `annophis-service-auth`| public routes, calling another service, debugging 401s   |
| `annophis-e2e`         | Playwright tests in `apps/e2e` against the running stack |

## Libs

| Lib                      | Tags    | Holds                                                                                                                              |
| ------------------------ | ------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `@annophis/domain-types` | shared  | Zod primitives: `TextUrn`, `TextSelector` (NFC code points), W3C `Annotation`                                                      |
| `@annophis/contracts`    | shared  | REST DTOs and event schemas per service (incl. the `ms-annotation` API schemas); the single source of truth                       |
| `@annophis/events`       | backend | Opt-in toolbox, used by no service now: `EventBus` (NATS JetStream), `withEntityEvents()` and the outbox relay                     |
| `@annophis/service-auth` | backend | `ServiceAuthGuard` (API key or the gateway's internal token), `@Public()`, `signInternalToken` / `verifyInternalToken`             |
| `@annophis/service-kit`  | backend | `AnnophisServiceModule.forRoot(...)`: `/health`, `/hello`, global `ServiceAuthGuard`, problem details, Prisma error mapping (no bus) |
| `@annophis/testing`      | backend | `createEventBusMock()` and other test helpers                                                                                      |

## Ports

Annophis owns fixed port ranges so it can run next to other local projects (which use 3000/4200/5432/8080 and friends). **Always pick new ports inside these ranges and keep the suffix per service the same across ranges.**

| Range     | Use                               |
| --------- | --------------------------------- |
| 6100–6199 | service backends (`BACKEND_PORT`) |
| 6200–6299 | reserved for future frontends     |
| 6400–6499 | infra host ports                  |

| Service        | Backend |
| -------------- | ------- |
| gateway        | 6100    |
| ms-projects    | 6101    |
| ms-annotation  | 6103    |
| text-service   | 6110    |
| ml-adapter     | 6120    |

| Infra                       | Host port | Inside Docker                                        |
| --------------------------- | --------- | ---------------------------------------------------- |
| Postgres (DB `annophis`)    | 6432      | `postgres:5432`                                      |
| NATS                        | 6422      | `nats:4222`                                          |
| NATS monitoring             | 6482      | `nats:8222`                                          |
| Keycloak (realm `annophis`) | 6480      | `keycloak.localhost:6480` (same port inside and out) |

The next free suffixes are `x02`, `x04`–`x09` for domain `ms-*` services, `x11`+ for text services and `x21`+ for adapters.

Each service uses Postgres schema `<svc>` with `-` replaced by `_`, owned by a user of the same name (password `dev`). `docker/init-data/01-schemas.sql` creates them. Inside Docker, the compose files override `DATABASE_URL` and `NATS_URL` to use the `postgres` and `nats` hosts; `.env` uses `localhost` for `pnpm dev`.
