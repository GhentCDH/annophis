# ms-annotation — annotation storage service

Stores annotations: create, read, replace, patch, delete and list. A plain NestJS app
(no crouton) in `backend/` (Nx project `ms-annotation-backend`), with its own Postgres
schema `ms_annotation`. Design, decision log and plans: [`docs/ms-annotation-storage/`](../../docs/ms-annotation-storage/annotation-storage-design.md).

## Running it

    docker compose up -d postgres                       # PostgreSQL 18, from compose.infra.yml
    cp apps/ms-annotation/.env.example apps/ms-annotation/.env   # first time
    pnpm nx run ms-annotation-backend:db-deploy         # apply the SQL migrations
    pnpm nx serve ms-annotation-backend                 # http://localhost:6103, rebuilds on change

`serve` runs the same tsup + SWC build as production (not `tsx`), so decorator metadata
and request validation behave as in production.

## Commands

| Command | What it does |
|---|---|
| `pnpm nx serve ms-annotation-backend` | run the service, rebuild and restart on change |
| `pnpm nx test ms-annotation-backend` | unit tests (`src/**/*.spec.ts`) |
| `pnpm nx run ms-annotation-backend:integration` | integration tests against a throwaway PostgreSQL 18 (Testcontainers; Docker must run) |
| `pnpm nx run ms-annotation-backend:load-check` | relations and batch load checks (design §8) in a throwaway Postgres; prints timings and checks query plans; on demand, not in CI |
| `pnpm nx run ms-annotation-backend:db-deploy` | apply pending SQL migrations (e.g. after pulling) |
| `pnpm nx run ms-annotation-backend:db-pull` | regenerate `prisma/schema.prisma` after adding a migration |
| `pnpm nx run ms-annotation-backend:prisma-generate` | regenerate the Prisma client (`generated/ms-annotation/prisma`) |
| open `http://localhost:6103/docs` (or `http://localhost:6200/api/ms-annotation/docs` via the gateway) | API documentation (Swagger UI) while `serve` runs |

## Relations and chains

- **Relations** (`kind: "relation"`) and **chains** (`kind: "chain"`) have no targets; they point at other
  annotations of the same project through `refs`: `[{ "role": "from" | "to" | "member", "annotationId": "…" }]`.
  A relation has exactly one `from` and one `to`; a chain has one or more `member`s, in order.
- Referenced annotations must exist and be in the same project (422 otherwise). Deleting an annotation that a
  relation or chain still references is a 409 listing them in `referencedBy` (D29): delete those first.
- `GET /annotations?ref=<id>`: relations and chains pointing at an annotation; add `kind=chain` for the chains
  it belongs to (members in order). `GET /annotations?refTarget=<text uri>`: all relations and chains on a text
  (versioned `source` or unversioned `documentUri`): the editor's "open a document" read.

## Batches and limits

- `POST /annotations:batch` with `{ "items": [ … ] }` (up to 1000 create bodies) answers `200` with
  `{ "results": [{ index, status: "created" | "exists" | "failed", id?, revision?, problem? }] }`. Valid items
  are committed together; a failed item carries the same problem document `POST /annotations` would return.
  Send client-supplied `id`s, so a crashed job can re-send the same batch: done items come back as `exists`.
  A `409 write-conflict` (a deadlock with another request writing the same ids) means nothing was stored: send
  the batch again.
- Items may reference annotations created earlier in the same batch (spans first, then their relations).
- Limits (env, D34 defaults): `LIMIT_BATCH_ITEMS=1000`, `LIMIT_BODY_BYTES=65536`, `LIMIT_TARGETS=100`,
  `LIMIT_SELECTORS_PER_TARGET=50`, `LIMIT_SELECTOR_BYTES=65536`, `LIMIT_REFS=1000`, `MAX_REQUEST_BYTES=10mb`.
  Over a field limit → 422 with a pointer; too many items or too large a request → 413.

## Changing the database

The database schema is plain SQL; Prisma only follows it.

1. Add `apps/ms-annotation/prisma/migrations/<YYYYMMDDHHMMSS>_<change>/migration.sql`
   (current UTC time; never edit a migration that's already merged).
2. `pnpm nx run ms-annotation-backend:db-deploy` — apply it to your dev database.
3. `pnpm nx run ms-annotation-backend:db-pull` — regenerate `prisma/schema.prisma`.
4. `pnpm nx run ms-annotation-backend:prisma-generate` — regenerate the client.
5. Commit the SQL file and `schema.prisma` together. The integration tests fail if they
   don't match.

Never run `prisma migrate dev`: it would generate SQL from `schema.prisma` and drop
indexes and constraints Prisma can't express.

## Open platform issues

- **Optional message bus** ([#27](https://github.com/GhentCDH/annophis/issues/27)). The gateway's `/health/services`, the e2e health/contract tests and the
  `compose.prod.yml` smoke test still expect every service to report `bus: true` and serve `/hello`.
  `ms-annotation` has no bus, so those checks fail for it until the platform makes the bus optional.
- **Event format.** The events phase is the test case for CloudEvents on NATS ([#28](https://github.com/GhentCDH/annophis/issues/28)).
- **Docker builds on Linux.** The root `.dockerignore` exception `!generated/*/*/types/package.json`
  makes BuildKit walk excluded folders, so a root-owned `var/pgdata` breaks local image builds; this
  app's Dockerfiles use their own `Dockerfile.*.dockerignore` without that exception.
