# events

An opt-in toolbox for the NATS message bus. No service uses it at the moment: nothing is published implicitly, and a service without the bus doesn't connect to NATS.

- `EventBus`: publish and subscribe over JetStream.
- `withEntityEvents`: a Prisma client extension that stores entity events in a transactional outbox.
- `relayOutbox`: publishes the outbox to NATS.

See [docs/events.md](../../docs/events.md). Storage phase 5 adds a separate CloudEvents library next to this one; it does not replace it.

This library was generated with [Nx](https://nx.dev).

## Running tests

- `nx test events` runs the unit tests via [Vitest](https://vitest.dev/).
- `nx run events:integration` runs the `EventBus` tests against a real NATS (`docker compose up -d --wait nats` first).
