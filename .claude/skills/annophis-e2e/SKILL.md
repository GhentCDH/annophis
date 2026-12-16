---
name: annophis-e2e
description: Write or run Annophis end-to-end tests (Playwright, apps/e2e) against the running docker compose stack. Use for cross-service flows and health checks.
---

# E2E tests

`apps/e2e` is a single Playwright project for the whole stack. It is tagged `scope:e2e` and `type:e2e`, so it may import shared libs only (e.g. `@annophis/contracts` for fixtures).

- **Run:** start the stack (`docker compose up`), then `pnpm nx run e2e:contract` (API contract tests) and `pnpm nx e2e e2e` (API flows). For one spec: `cd apps/e2e && pnpm exec playwright test health.spec.ts`.
- **Targets:**
  - `baseURL` is the gateway: `GATEWAY_URL`, default `http://localhost:6100`.
  - Service backends come from `src/services.ts`: ports from `AGENTS.md`, overridable with `E2E_<SVC>_URL`.
- **No `webServer`.** The tests expect the stack to be running. Never start services from a test.
- **Specs** go in `apps/e2e/src/<area>.spec.ts`. Use `request` for API checks. There is no UI yet; when one comes, add a browser project and use semantic locators (`getByRole`, `getByLabel`) with web-first `expect(...)`, no `waitForTimeout`.
- **Keep them independent.** Each test creates the data it needs and does not rely on order or on other tests' data.
- `e2e` and `contract` are **not** part of `nx affected -t test`. CI runs them in `e2e.yml` against the running stack without NATS, then starts NATS and runs `nx run events:integration` (EventBus against real NATS) last.
- Projects: `contract` (`src/contract/*.contract.ts`), `api` (`*.spec.ts`).
