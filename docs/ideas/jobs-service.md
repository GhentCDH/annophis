# Jobs Service — Direction

**Status:** Direction, not yet a spec. Out of scope for the storage service.
**Last updated:** 2026-10-05
**Related:** [decision-log.md](../ms-annotation-storage/decision-log.md) (D32, D33, O13) ·
[annotation-storage-design.md](../ms-annotation-storage/annotation-storage-design.md)

## 1. Why a jobs service

Some platform tasks take minutes or hours and can't run inside one HTTP request:

- **model runs:** call the ML hub, convert its LIF output, write tens of thousands of
  suggestions to storage
- **imports** of existing annotation data
- **exports**, such as dataset releases
- **re-emits and reindexing** of large projects

They all need the same things: a queue, progress reporting, retries, cancellation, a
record of what ran, and protection against duplicate work after a crash. Instead of
building that into each service, one **platform-wide jobs service** handles it (D33).
Model runs are one job type among others.

Storage stays synchronous and simple. Jobs use storage's ordinary API
(`POST /annotations:batch`, later a bulk delete) and control the pace themselves.

## 2. Architecture: jobs on NATS JetStream

NATS JetStream is already part of the platform, for events. The jobs service reuses it.

```
 UI / services ──▶ Jobs API (submit, get, list, cancel, watch)
                       │
                       ├──▶ KV bucket JOBS_STATE      live state + progress per job
                       ├──▶ jobs table (Postgres)     searchable job record
                       ▼
                 stream JOBS (work queue)
                 subjects jobs.model-run, jobs.import, jobs.export, jobs.re-emit
                       │
             ┌─────────┼─────────┐
             ▼         ▼         ▼
          workers per job type (pull consumers, scalable)
             │
             └──▶ storage API, ML hub, collection service, …
```

**Dispatch: a work-queue stream (`JOBS`)**

- In a work-queue stream, each job message goes to **exactly one** worker and is removed
  once it's acknowledged.
- Workers are durable pull consumers with explicit acknowledgement. Starting more
  workers scales them out.
- **Long jobs** send "in progress" acknowledgements every few seconds, which extends the
  ack deadline. If a worker crashes, the heartbeats stop and JetStream redelivers the job
  to another worker.
- **Retries:** a failed attempt is negatively acknowledged with a delay (backoff). After
  N attempts the job moves to a dead-letter subject and its state becomes `failed`.

**Live state: a KV bucket (`JOBS_STATE`)**

```json
{
  "type": "model-run",
  "project_uri": "https://id.annophis.example/projects/evwrit",
  "status": "running",
  "progress": { "done": 30000, "total": 50000, "step": "writing" },
  "attempt": 1,
  "submitted_by": "https://id.annophis.example/users/7c1e…",
  "submitted_at": "2026-10-05T09:00:00Z",
  "started_at": "2026-10-05T09:00:04Z",
  "cancel_requested": false,
  "error": null
}
```

- The UI can **watch** a job's key and get every update without polling.
- State changes use **compare-and-set** on the KV revision, so two workers can't both move
  a job from `queued` to `running`.
- **Cancellation:** the UI sets `cancel_requested`, and the worker checks it between steps
  and stops cleanly.
- A time-to-live removes old entries; the jobs table keeps the record.

**Searchable record: a small `jobs` table** in the jobs service's own Postgres, updated
on every state change. It backs the job list in the UI and the admin history ("all
failed imports for project X last week"), which a key-based KV bucket can't answer
efficiently.

Both sit behind one small jobs-service interface, so these choices stay internal.

## 3. Job lifecycle

```
queued ──▶ running ──▶ done
   │          │  ├────▶ failed      (after N attempts)
   │          │  └────▶ cancelled   (cancel_requested)
   └──────────┴───────▶ cancelled   (cancelled before start)
running ──(worker crash)──▶ redelivered ──▶ running (attempt + 1)
```

## 4. Rules for workers

1. **At-least-once delivery.** A job can run twice after a crash, so every job must be
   safe to repeat.
2. **Retry-safe writes to storage.** Workers supply **deterministic annotation ids**, e.g.
   UUIDv5 of the run id and the prediction index. Storage treats re-creating an id with
   the same content as success (D32), so a resumed job writes no duplicates.
3. **Progress** is written to the KV bucket at least every few seconds, together with the
   in-progress acknowledgement.
4. **Cancellation** is checked between batches. A cancelled job leaves what it has already
   written; clean-up is a separate, explicit step.
5. **Errors** are recorded in the job state, with enough detail to retry or diagnose.

## 5. Job API (sketch)

| Method & path | Purpose |
|---|---|
| `POST /jobs` with `{type, project_uri, params}` | submit a job; returns `202` with the job id |
| `GET /jobs/{id}` | current state and progress |
| `GET /jobs?project=…&type=…&status=…` | list jobs (from the jobs table) |
| `POST /jobs/{id}:cancel` | request cancellation |
| `GET /jobs/{id}/events` | live updates (server-sent events, fed by a KV watch) |

## 6. Model runs

A model run as a job, in this order:

1. **Run the model and stage the results.** Send the documents to the ML hub, convert the
   LIF output into storage annotations (`generator` = model version, `origin_uri` = this
   run, `status` = `suggested`), align spans to the layer's granularity, and validate them
   against the layer's annotation schema. **Nothing in storage changes yet.** If this step
   fails, the previous run's suggestions are untouched.
2. **Filter.** Drop predictions that match an annotation that already exists and was
   reviewed (accepted or rejected), so people don't see rejected suggestions again.
3. **Clean up and write.** Remove the previous run's **unreviewed** suggestions, then
   write the new ones in batches of up to 1000. Reviewed annotations (accepted, rejected,
   curated) always stay. Writing first and deleting afterwards avoids even a brief moment
   without suggestions.

Where staged results live between steps 1 and 3 (the jobs database or object storage) is
still open.

### Bulk clean-up in storage (O13, postponed)

The clean-up in step 3 needs a bulk delete in storage. It's **postponed** until model runs
are implemented (D33). The options discussed:

1. **Bulk delete by filter**, e.g.
   `DELETE /annotations?origin=<run>&status=suggested[&dry_run=true]`:
   - it requires `origin` or `generator` **plus** `status`, so a typo can't remove
     reviewed work
   - it works in chunks and is idempotent: repeating it continues where it stopped
   - references only block a deletion when the referencing annotation is outside the set
     being deleted
   - one tombstone event per deleted annotation
2. **Replace as part of a batch:** `POST /annotations:batch` with
   `replaces: {origin, status}`.
3. **A storage-side asynchronous job**, which a platform-wide jobs service makes
   unnecessary.

A related choice: **delete** old unreviewed suggestions, or **mark them `superseded`**.

## 7. Other job types

- **Import:** read an external dataset, convert it, write it to storage with
  deterministic ids derived from the source records (`origin_uri` = the source record).
- **Export / dataset release (D36):** read from storage or the search service and write an
  **immutable** file, e.g. deposited on Zenodo with a DOI, so a publication can cite the
  data exactly as it was. This replaces named snapshots inside storage.
- **Re-emit:** call storage's `POST /admin/re-emit` for a project or layer, e.g. after a
  change in the search configuration, and track it as a job.

## 8. Open questions

- Scheduled and recurring jobs (cron). JetStream supports delayed retries, but recurring
  schedules need a small scheduler or a Kubernetes CronJob.
- Retention of job records and of KV entries.
- Where staged model-run results are kept.
- The design of storage's bulk delete (section 6).
- Access control: who may submit, see and cancel which jobs (depends on O1).
- Limits on concurrent jobs per project, and job priorities.
