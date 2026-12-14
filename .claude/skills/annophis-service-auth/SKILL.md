---
name: annophis-service-auth
description: How Annophis services authenticate each other (service API keys, public routes). Use when adding endpoints, calling another service, or debugging 401s.
---

# Service auth

`ServiceAuthGuard` (`@annophis/service-auth`) is **global** in every service (registered by `AnnophisServiceModule`). Every route needs an `X-Api-Key` header with a key from `SERVICE_API_KEYS`, else 401.

- **Public routes:** put `@Public()` on the handler or controller (e.g. `/health`). Only for routes that are safe for anyone.
- **Clients** never call a service directly. They go through the gateway (`/<svc>/*`), which sets `X-Api-Key` to its own `SERVICE_API_KEY` and drops any key the client sent.
- **Calling another service:** send your own `SERVICE_API_KEY` as `X-Api-Key`, and use the service's URL (`ANNOPHIS_<SVC>_URL`).
- **Env per service:** `SERVICE_API_KEY` (the key it sends), `SERVICE_API_KEYS` (comma-separated keys it accepts), `SERVICE_AUTH=off` disables the check (local debugging only).
- **New service:** add its key to `SERVICE_API_KEYS` of every service (`.env.example`, `.env.prod.example`, Vault).
- `req.caller` is `{ type: 'service' }` after the guard. There is no user identity yet: that comes with the login.

**Debugging 401:** is the route meant to be public (`@Public()`)? Does the caller send `X-Api-Key`? Is that key in the receiver's `SERVICE_API_KEYS`? In e2e, direct calls use `apiKeyHeaders` from `apps/e2e/src/services.ts`.
