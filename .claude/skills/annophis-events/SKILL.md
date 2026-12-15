---
name: annophis-events
description: Publish or subscribe to Annophis bus events (NATS JetStream via EventBus), opt-in per service. Use when a service must react to, or announce, a change in another service.
---

# Events

**The bus is opt-in.** Every service may publish and listen on the bus; nothing is published implicitly; a service without the bus doesn't connect to NATS. `AnnophisServiceModule` has no bus and no service uses one yet, so a service that wants it wires it itself.

The toolbox is `@annophis/events` (`libs/events`): `EventBus`, `withEntityEvents` and `relayOutbox`. It stays available and unused. Storage phase 5 (#28) adds a separate CloudEvents library next to it.

- **Opt in:** provide both `{ provide: EVENTS_OPTIONS, useValue: { service: '<svc>' } }` (`EventsOptions` is `{ service: string; servers?: string }`; `servers` defaults to `NATS_URL`) and `EventBus` in the service's module. Set `NATS_URL` in its env, compose and Nomad config, and add `depends_on: nats` where it needs it.
  - **Limitation:** `EventBus` awaits `connect()` in `onModuleInit` without `waitOnFirstConnect`, so a service that provides it can't start while NATS is down. Storage phase 5 (#28) builds the opt-in wiring (start with NATS down, outbox drain) in the new CloudEvents library; `libs/events` isn't fixed for this.
- **Health:** a missing `bus` counts as healthy. Reporting `bus: true|false` needs a hook in service-kit (`/health` is hard-coded in its `HealthController`, so a service can't add its own); phase 5 (#28) builds it.
- **Publish:** `await bus.publish('<svc>.<entity>.<verb>', data, subjectId?)`.
  - Use past-tense verbs: `created`, `updated`, `deleted`.
  - The NATS subject becomes `annophis.<type>`. The envelope (`id`, `source`, `time`, `dataVersion`) is added for you.
  - Define the payload schema first (`annophis-contract` skill).
- **Subscribe** (e.g. in `onApplicationBootstrap`): `await bus.subscribe('<svc>.<entity>.*', handler)`.
  - It creates one durable consumer per service and filter.
  - **Handlers must be idempotent.** A throw means NAK and redelivery. Dedupe on `event.id` when the side effect is not idempotent.
  - Validate input with the contract schema: `X.parse(event)`.
- **Entity events are not automatic.** `withEntityEvents(new PrismaClient({ adapter }), '<svc>')` stores each write in an `outbox` table in the same transaction, and `relayOutbox` publishes it. A service that opts in needs `model Outbox` in its Prisma schema, `"excludeTables": ["outbox"]` in `data-source.json`, and something that runs the relay. The contract is `EntityChangedEvent` in `@annophis/contracts`. Never publish entity events from controllers.
- **Other events** (e.g. "import finished"): `bus.publish(type, data)` directly. That path is not transactional.
- **Stream:** one JetStream stream `ANNOPHIS` on `annophis.>`. Inspect with `docker run --rm -it --network annophis-net natsio/nats-box nats sub -s nats://nats:4222 'annophis.>'`, or watch the `http://localhost:6482` monitoring page.
- **Tests:** use `createEventBusMock()` from `@annophis/testing`. It records `publish` calls without NATS.
