# History Service — Direction

**Status:** Direction, not yet a spec. Out of scope for the storage service. **Not in the
first release** (D35).
**Last updated:** 2026-10-05
**Related:** [decision-log.md](../ms-annotation-storage/decision-log.md) (D35) ·
[annotation-storage-design.md](../ms-annotation-storage/annotation-storage-design.md) ·
[jobs-service.md](jobs-service.md)

## 1. Purpose

Keep the history of every annotation, for:

- **provenance:** who changed what, and when
- **undo and restore** after mistakes
- **reproducibility:** what the data looked like on a given date

Storage keeps only the current state, plus a `revision` counter (D6). History lives in
this separate service, in line with the event split (D14): storage stays single-purpose.

Dataset releases ("the corpus as cited in our article") are **not** this service's job.
They're export jobs in the [jobs service](jobs-service.md) that produce immutable files,
e.g. deposited with a DOI (D36).

## 2. Accepted consequence of building it later

JetStream keeps `ANNOTATIONS` events for 30 days (D34). **Changes made before the history
service exists, and older than that window, are lost.** When the service starts, it can
initialize itself with the current state of every annotation by triggering a `re-emit`
in storage, but earlier revisions can't be recovered.

If history becomes important before the service is built, a cheap stopgap is to start
only its consumer (section 3, step 1) early, so events are archived.

## 3. Minimal design

1. **Consumer** on the `ANNOTATIONS` stream (durable, explicit ack). It writes every
   `annotation.upserted` and `annotation.deleted` event to its own table. It's idempotent,
   because the key is `(annotation_id, revision)`.

   ```sql
   CREATE TABLE annotation_revision (
     annotation_id  uuid NOT NULL,
     revision       int  NOT NULL,
     change         text NOT NULL CHECK (change IN ('created','updated','deleted')),
     snapshot       jsonb NOT NULL,        -- same JSON as storage's GET /annotations/{id}; tombstone for deletes
     changed_at     timestamptz NOT NULL,
     changed_by     text NOT NULL,         -- user URL
     PRIMARY KEY (annotation_id, revision)
   );
   ```

2. **Read API**
   - `GET /annotations/{id}/revisions`: the list of revisions (number, change, who, when)
   - `GET /annotations/{id}/revisions/{n}`: the full snapshot of revision *n*
   - Restoring is done through storage: a normal `PUT` with the old content, which
     creates a new revision.

3. **Gap detection.** Revisions are consecutive per annotation, so a missing number means
   an event was lost (e.g. dead-lettered). A periodic check reports gaps. A gap can't be
   refilled from storage, which only has the current state, but it can be marked.

4. **Retention rule.** No history is kept for ML suggestions that were deleted while still
   unreviewed (`status = suggested`, never changed by a person). This keeps model-run churn
   out of the history.

## 4. What it needs from the event contract

- Full snapshots in `annotation.upserted`, including `modified_at` and `modified_by`.
  Already the case.
- Tombstones that include **who deleted** the annotation: `deleted_by` was added to the
  `annotation.deleted` payload for this.
- `reason: re-emit` events are recognised as **not** being new revisions: their revision
  number is already known, so the idempotent insert ignores them, and if the revision is
  new to the service (e.g. on first start), it's stored as the starting point.

## 5. Later features

- "Project as of date X" queries
- diffs between revisions
- removal of a user's personal data from the history (privacy requests)
- retention policies per project
