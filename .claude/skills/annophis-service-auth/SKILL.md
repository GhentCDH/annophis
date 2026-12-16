---
name: annophis-service-auth
description: How Annophis services authenticate callers (service API keys, the gateway's internal user token, public routes). Use when adding endpoints, calling another service, or debugging 401s.
---

# Service auth

`ServiceAuthGuard` (`@annophis/service-auth`) accepts two kinds of caller:

- **A service:** `X-Api-Key` with a key from `SERVICE_API_KEYS`. Then `req.caller = { type: 'service' }`.
- **A user, through the gateway:** `X-Internal-Token`, a short-lived HS256 JWT (`iss` `annophis-gateway`, `aud` = the receiving service's `SERVICE_NAME`, `sub` = user id, plus `roles` and `email`), signed with `INTERNAL_JWT_SECRET` (`signInternalToken`). Then `req.caller = { type: 'user', userId, roles, ... }`.

Anything else is a 401.

- **Where it runs:** global in every service that uses `AnnophisServiceModule`. ms-annotation does not use service-kit: it puts `@UseGuards(ServiceAuthGuard)` on its controllers and turns the caller into `creatorId` / `modifiedBy` (`acting-user.ts`).
- **Public routes:** put `@Public()` on the handler or controller (e.g. `/health`). Only for routes that are safe for anyone.
- **Clients** never call a service directly. They go through the gateway (`/<svc>/*`), which sets `X-Api-Key` to its own `SERVICE_API_KEY` and drops any `X-Api-Key` or `X-Internal-Token` the client sent. There is no user login yet, so the gateway sends no user tokens.
- **Calling another service:** send your own `SERVICE_API_KEY` as `X-Api-Key`, and use the service's URL (`ANNOPHIS_<SVC>_URL`).
- **Env per service:** `SERVICE_API_KEY` (the key it sends), `SERVICE_API_KEYS` (comma-separated keys it accepts), `INTERNAL_JWT_SECRET` (same value everywhere; ms-annotation does not start without it), `SERVICE_AUTH=off` disables the check (local debugging only).
- **New service:** add its key to `SERVICE_API_KEYS` of every service (`.env.example`, `.env.prod.example`, Vault).

**Debugging 401:** is the route meant to be public (`@Public()`)? Does the caller send `X-Api-Key` or `X-Internal-Token`? Is the key in the receiver's `SERVICE_API_KEYS`? Is the token for this service (`aud`), not expired, and signed with the same `INTERNAL_JWT_SECRET`? In e2e, direct calls use `apiKeyHeaders` from `apps/e2e/src/services.ts`.
