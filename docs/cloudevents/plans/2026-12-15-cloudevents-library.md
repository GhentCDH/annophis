# CloudEvents Library (`libs/cloudevents`) — Implementation Plan

> **Status (2026-12-15):** technical details only, moved here from the CloudEvents proposal ([#28](https://github.com/GhentCDH/annophis/issues/28)). The task breakdown (files, interfaces, tests per task) is written when the work starts.
> Related: [storage roadmap](../../ms-annotation-storage/plans/2026-10-05-annotation-storage-roadmap.md) (phase 5 is the first user) · decisions D43 and D44 in the [decision log](../../ms-annotation-storage/decision-log.md) · issue [#30](https://github.com/GhentCDH/annophis/issues/30) (deferred from #27, covered here).

**Goal:** a CloudEvents-based message bus library that replaces `libs/events`, ready for `ms-annotation` to publish its events with (storage phase 5).

**Spec:** the CloudEvents proposal (#28): format, naming, the three parts of the implementation (declaring events, bus interface, transactional outbox), what's not in the first version. This plan adds the technical details below.

**Repo / branch:** `/home/flamsens/Code/annophis`, a new branch from `main`, its own PR linked to #28 (and closing #30). Conventional Commits.

**Not in this plan:** anything from the proposal's "Not in the first version" list; the storage service's own changes (storage roadmap, phase 5).


## Library

- `libs/cloudevents` (`@annophis/cloudevents`, working name), generated with `nx g @nx/js:lib`, tags like the other backend libs.
- `@nats-io/*` is imported only in the library's NATS implementation; an ESLint `no-restricted-imports` rule enforces that elsewhere.
- **Replaces `libs/events`.** The same PR removes `libs/events` and what depends on it: `eventEnvelope` and `EntityChangedEvent` in `libs/contracts`, `createEventBusMock` in `libs/testing`, the `events:integration` CI step, and the old `ANNOPHIS` stream (dev NATS data can be reset). `docs/events.md` and the agent docs are rewritten.
- Covers issue #30 (deferred from #27): the opt-in module, start without NATS, the outbox draining once NATS is back, `bus` in `/health` (needs a hook in service-kit's `HealthController`), and an optional NATS task in Nomad.

## Envelope and `defineEvent`

- CloudEvents 1.0, JSON, structured mode. Required: `specversion`, `id`, `type`, `source`; we always set `time`, `datacontenttype: application/json` and `dataschema`. No extension attributes in the first version; if one is added later, its name uses lowercase letters and digits only and it applies to every event.
- `create` generates `id` as a UUIDv7, sets `time` and `specversion`, and validates `data` with Zod.
- JSON Schemas are generated from the Zod schemas (Zod 4 `z.toJSONSchema`) at build time; where they're published is decision 4.

## Bus (NATS JetStream)

- **Publish:** JetStream publish on subject = `type`, header `Nats-Msg-Id` = event `id` (JetStream drops duplicates within its window, default 2 minutes).
- **Streams:** a publishing service ensures its own stream at startup (name, subjects `annophis.<entity>.>`, max age). `ANNOTATIONS`: 30 days.
- **Subscribe:** a durable pull consumer per consumer name and filter, explicit ack. All running copies of a service share it, so each event goes to one copy.
- **Failures:** redelivery with backoff, at most 5 attempts. After the 5th the library publishes the event to `annophis.deadletter.<consumer>` and acks it, so one bad event can't block the consumer. A stream `DEADLETTERS` (`annophis.deadletter.>`) keeps them for inspection.
- **NATS down:** connect with `waitOnFirstConnect`, set up streams and consumers once connected; `isConnected()` feeds `/health`.

## Consumer rules (for every consumer, in any language)

1. Durable pull consumer with explicit ack.
2. Idempotent: deduplicate on `id`; for entity events, keep the last seen revision per entity (`data.revision`) and ignore events at or below it. Keep tombstone revisions at least as long as the stream's retention, so a late `upserted` can't bring a deleted entity back.
3. Entity ids are never reused.
4. Catch up through re-emit, not by replaying the stream from the start.
5. At-least-once delivery; order is kept per CloudEvents `subject` (per entity), not across subjects.

## Outbox

- **Table per service**, from reference SQL the library ships (each service copies it into its own migrations): `id` (event id, primary key), `type`, `event` (the finished CloudEvent, `jsonb`), `created_at`, `published_at` (null = not yet relayed), `attempts`, `last_error`, `claimed_until` (lease while a relay publishes it); index on `created_at` where `published_at` is null. The entity id and revision live in the event itself (`subject`, `data.revision`), not in extra columns.
- **Prisma by shape:** each service generates its own Prisma client, so the library types only what it uses:

  ```ts
  type SqlTx = {
    $executeRawUnsafe(query: string, ...values: unknown[]): Promise<number>;
    $queryRawUnsafe<T = unknown>(query: string, ...values: unknown[]): Promise<T>;
  };

  type OutboxStore = {
    claim(batch: number, leaseMs: number): Promise<CloudEvent[]>;
    markPublished(ids: string[]): Promise<void>;
    markFailed(id: string, error: string): Promise<void>;
    purgePublishedBefore(date: Date): Promise<number>;
  };
  ```

  No Prisma extension (`$extends`): inside a service's own transaction it would open a separate one.
- **Relay:** polls, claims the oldest unpublished rows (`FOR UPDATE SKIP LOCKED`, batches of 100), publishes them in order and marks them published; it stops a batch at the first failure so order is kept. Several copies of a service can run it safely.
- **Clean-up:** hourly, deletes published rows older than 7 days, in small batches.
- Only the Prisma/Postgres adapter is built. A MongoDB adapter is written when a MongoDB service exists. A service in another language implements the same table and relay from this description.

## Tests

- Unit: `defineEvent`, the envelope, the relay and the bus logic against the in-memory fake.
- Outbox integration against real Postgres (Testcontainers): the event commits and rolls back with the change; two relays never publish the same row; clean-up.
- Consumer integration against real NATS (`nx run cloudevents:integration`, in CI), with a throwaway consumer: a published event is received and acked; a throwing handler gets the event redelivered with backoff; after the 5th failure it lands on the dead-letter subject and isn't redelivered; a restarted consumer resumes after the last acked event; a duplicate delivery (same `id`) reaches the handler and the test consumer shows the dedupe.

