# Events

Services never read each other's databases. They talk through **REST**, or through **events** on NATS JetStream when a service needs that.

## The rule

**Every service may publish and listen on the bus; nothing is published implicitly; a service without the bus doesn't connect to NATS.**

- **The bus is opt-in.** No service uses it today. `AnnophisServiceModule` has no bus, and `GET /health` answers `{ service, status }` with no `bus` field.
- **No automatic events.** A database write does not emit an event. A service that wants to announce something publishes it explicitly.
- **NATS keeps running** in the dev and prod stacks, but services don't need it to start. For the gateway, a missing `bus` is healthy and the status page shows "not used"; `bus: false` makes a service degraded, as do a non-ok status and crouton errors.

## What exists: `libs/events`

`@annophis/events` stays in the repo, unused by any service, with its unit tests and its NATS integration tests:

- `EventBus`: publish and subscribe over JetStream.
- `withEntityEvents`: a Prisma client extension that writes entity events to a transactional outbox table.
- `relayOutbox`: publishes that outbox to NATS.

A service that opts in has to wire these itself (provide an `EventBus`, add an outbox table if it uses `withEntityEvents`). Nothing is wired for it.

Storage phase 5 ([#28](https://github.com/GhentCDH/annophis/issues/28)) adds a separate CloudEvents library next to `libs/events`. It does not replace it.

## Using the bus

- **Stream:** `ANNOPHIS`, subjects `annophis.<type>`.
- **Envelope:** `{ id, type, source, time, subject, dataVersion, data }`. Schemas live in `@annophis/contracts`.
- **Subscribing:** one durable consumer per service and filter. A handler that throws is NAKed and the message is redelivered, so handlers must be idempotent.

Once a service opts in to the bus:

```ts
await bus.subscribe('ms-projects.project.*', async (event) => {
  const e = EntityChangedEvent.parse(event); // validate with the contract
  // ... idempotent side effect, dedupe on e.id if needed
});
```

`pnpm nx run events:integration` tests the `EventBus` against real NATS: delivery with the envelope, and redelivery after a handler throws. CI runs it last in the e2e workflow, after the rest of the stack has been tested without NATS.

## Watching the bus

These apply once a service opts in to the bus.

- Monitoring: http://localhost:6482
- Live tail: `docker run --rm -it --network annophis-net natsio/nats-box nats sub -s nats://nats:4222 'annophis.>'`

See the `annophis-events` and `annophis-contract` skills for adding events.
