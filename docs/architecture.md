# Architecture

Annophis is a set of small services. Each **owns its data** (its own Postgres schema) and talks to the others only through **REST**, or through **events on the bus** for a service that opts in (none does yet). Services accept only calls with a service API key (`X-Api-Key`) or the gateway's internal user token (`X-Internal-Token`); the gateway adds its own key when it proxies. There is no user login and no real frontend yet.

## Overview

```mermaid
flowchart TB
  client([Client]) --> gw
  gw["gateway :6100<br/>/#lt;svc#gt;/* proxy · /health/services"]

  subgraph svc[Services]
    projects["ms-projects :6101"]
    annotation["ms-annotation :6103"]
    text1["text-service :6110<br/>Go, read-only"]
    ml["ml-adapter :6120"]
  end

  subgraph infra[Infra · Docker]
    pg[("Postgres :6432<br/>schema per service")]
    nats{{"NATS JetStream :6422<br/>stream ANNOPHIS<br/>not used yet"}}
  end

  gw -- "/#lt;svc#gt;/* · GET /health" --> svc
  svc --> pg
  gw --> pg
  svc <-. "opt-in events" .-> nats
```

- **Gateway** is the only entry point: it proxies `/<svc>/*` to each service and reports the health of the whole stack on `GET /health/services`.
- **Services** are NestJS backends. Each has its own Postgres schema (`ms_projects`, …). The bus is opt-in: no write publishes an event by itself (see [events.md](events.md)).
- **ms-annotation** is the annotation storage service. It has its own layout (no service-kit); its design is in [annotation-storage/](annotation-storage/annotation-storage-design.md). Annotations point at texts by URI (a text service URN is valid) and at projects by `projectUri`.
- **ml-adapter** bridges to external ML models. **text-service** is the Go [annophis-text-service](https://github.com/GhentCDH/annophis-text-service): it serves the texts (`.txt` and CEX) by CTS URN, read-only. It has no database, no bus and no API-key check; only the gateway reaches it.

## What every backend contains

```mermaid
flowchart TB
  subgraph backend["apps/#lt;svc#gt;/backend"]
    kit["AnnophisServiceModule.forRoot()<br/>/health · /hello · ServiceAuthGuard · problem details"]
    ctrl["controllers"]
    prisma["src/app/prisma.ts<br/>PrismaClient"]
  end
  kit -.->|guards| ctrl
  ctrl --> prisma
  prisma --> pg[("Postgres schema #lt;svc#gt;")]
```

| Piece         | Where                           | Purpose                                                       |
| ------------- | ------------------------------- | ------------------------------------------------------------- |
| Prisma client | `backend/src/app/prisma.ts`     | the client; Nest token `PRISMA`                               |
| Prisma schema | `prisma/default/schema.prisma`  | models and migrations; the client goes to `generated/<svc>/`  |
| service kit   | `@annophis/service-kit`         | `/health`, `/hello`, global service auth, RFC 9457 errors     |
| contracts     | `@annophis/contracts`           | Zod schemas for DTOs and events: the single source of truth   |

## Repository layout

```mermaid
flowchart LR
  root["annophis/"] --> apps["apps/"]
  root --> libs["libs/"]
  root --> gen["generated/"]
  root --> docker["docker/"]
  apps --> svcapp["#lt;svc#gt;/<br/>backend/, prisma/, .env.example"]
  apps --> e2e["e2e/<br/>Playwright"]
  libs --> shared["domain-types · contracts<br/>(scope:shared)"]
  libs --> back["events · service-auth · service-kit · testing<br/>(scope:backend)"]
  gen --> gensvc["#lt;svc#gt;/default/client<br/>Prisma client, git-ignored"]
  docker --> init["init-data/ (Postgres) · keycloak/ (realm, unused for now)"]
```

Module boundaries are enforced by lint: backend never imports frontend code, shared libs stay framework-free, and apps never import other apps. See the table in [AGENTS.md](../AGENTS.md#module-boundaries-enforced-by-lint).

## Running it

| Mode                              | Command                                           | When                                            |
| --------------------------------- | ------------------------------------------------- | ----------------------------------------------- |
| Infra in Docker, apps on the host | `docker compose up -d postgres` + `pnpm dev`      | day-to-day development, and what CI's e2e does  |
| Everything in Docker              | `docker compose up`                               | a quick demo; heavy (one dev container per app) |

Ports live in fixed ranges so Annophis runs next to other stacks: backends 61xx, future UIs 62xx, infra 64xx.
