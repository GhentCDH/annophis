---
name: annophis-add-service
description: Add a new Annophis service under apps/. Use when asked to create a microservice, ms, adapter or text service.
---

# Add a service

`<svc>` is kebab-case (e.g. `ms-projects`). `<svc_u>` is the same name with `_` instead of `-` (Postgres user and schema). Take a backend port from the Annophis range in `AGENTS.md` (61xx). Never use ports outside the ranges.

Every service has the same shape, so copy an existing one with no models of its own (e.g. `apps/ml-adapter`).

1. Copy the files:
   ```sh
   mkdir -p apps/<svc>
   cp -r apps/ml-adapter/{backend,prisma,.env.example,Dockerfile.dev,Dockerfile.prod} apps/<svc>/
   cp compose.app.ml-adapter.yml compose.app.<svc>.yml
   rm -rf apps/<svc>/prisma/default/migrations/*/  # keep migration_lock.toml
   ```
2. Replace `ml-adapter` with `<svc>`, `ml_adapter` with `<svc_u>` and the port `6120` with yours in every copied file: `backend/package.json`, `backend/project.json`, `backend/tsup.config.ts`, `backend/src/app/prisma.ts`, `backend/src/main.ts` (Swagger title), `prisma/default/schema.prisma` (client output), `.env.example`, both Dockerfiles and `compose.app.<svc>.yml`.
3. Add your models, then generate the first migration. With the dev DB running:
   ```sh
   pnpm --filter @<svc>/backend prisma:migrate --name init
   ```
   Offline: `prisma migrate diff --from-empty --to-schema prisma/default/schema.prisma --script` into `prisma/default/migrations/<timestamp>_init/migration.sql`.
4. Register the service:
   - `tsconfig.base.json`: `"@<svc>/generated-default-client": ["./generated/<svc>/default/client"]`.
   - `compose.yml`: include `compose.app.<svc>.yml`.
   - `docker/init-data/01-schemas.sql`: `CREATE USER <svc_u> WITH PASSWORD 'dev' CREATEDB; CREATE SCHEMA <svc_u> AUTHORIZATION <svc_u>; GRANT CREATE ON DATABASE annophis TO <svc_u>;`. It runs on an empty volume only, so reset with `docker compose down && rm -rf var/pgdata`.
   - `apps/gateway/backend/src/services.ts`, `apps/e2e/src/services.ts`, and `ANNOPHIS_<SVC_U>_URL` in `compose.app.gateway.yml`.
   - API key: `SERVICE_API_KEY=dev-key-<svc>` in its `.env.example`, and add `dev-key-<svc>` to `SERVICE_API_KEYS` in every service's `.env.example` (see the `annophis-service-auth` skill). Keep `INTERNAL_JWT_SECRET` the same as in the other services.
   - No bus by default. Wire `@annophis/events` only if the service needs it (see the `annophis-events` skill).
   - Production: `compose.prod.yml` (`<svc>-migrate` + `<svc>`), `compose.prod.smoke.yml`, `.env.prod.example`, the matrix in `.github/workflows/docker-build.yml`, the port list in `.github/workflows/e2e.yml`, and `deploy/nomad/annophis/*.vars.yaml`.
   - The Ports table in `AGENTS.md`.
5. Verify: `pnpm install`, `pnpm nx run-many -t lint typecheck build`, then `docker compose up`.

Never edit `generated/<svc>/` by hand.
