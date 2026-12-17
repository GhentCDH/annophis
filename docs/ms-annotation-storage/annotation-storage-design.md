# Annotation Storage Service — Design

**Status:** Draft. Sections 1–4 were approved during design sessions and revised on
2026-10-01, 2026-10-02 and 2026-10-05 (D21–D38). Open points are listed below and are still under
discussion.
**Last updated:** 2026-10-05
**API naming:** JSON fields are camelCase (D39); SQL blocks show snake_case column names.
**Related:** [decision-log.md](decision-log.md) ·
[layer-schema-model.md](../ms-annotation-layer/layer-schema-model.md) ·
[access-control-options.md](archive/access-control-options.md) ·
[jobs-service.md](../ideas/jobs-service.md) ·
[history-service.md](../ideas/history-service.md) ·
[inception-uima-schema.md](../reference/inception-uima-schema.md)

## Open points

The numbers match the [decision log](decision-log.md). **Only O1 (access control) is
still open for storage**, and storage has a pluggable auth hook until it's decided. All
other points are closed, deferred without breaking changes, or belong to other specs.

| # | Topic | Current assumption in this design |
|---|---|---|
| O1 | Access control | A pluggable auth hook (see [access-control-options.md](archive/access-control-options.md)) |
| O3 | Where layer configuration lives | **Closed for storage** (D28, D29). Storage only uses the generated annotation schema |
| O4 | Field flag vocabulary for schemas | Schema-service spec; doesn't change storage |
| O6, O7 | Search service and W3C publisher | Separate specs, not yet written; don't change storage |
| O8 | Re-anchoring to new document versions | **Deferred (D38).** Annotations stay on their version |
| O9 | Search inside dense layers | **Deferred (D38)** |
| O10 | Schema model: own model versus LinkML, field IRI policy, definition format | Schema-service spec; doesn't change storage |
| O11 | Lookup values: label refresh | Schema-service spec; `lookup-ref` values are stored as `{id, label}` in the body |
| O12 | Will texts be versioned? | **Deferred (D38).** `documentUri` stays optional on targets |
| O13 | Bulk clean-up of ML suggestions after a re-run | **Postponed** until model runs are implemented (D33). Options are in [jobs-service.md](../ideas/jobs-service.md) |
| O14 | Offset counting convention | **Closed for storage (D37).** Convention: code points over the NFC text; see [text-offsets.md](../reference/text-offsets.md) |
| O15 | Who owns the platform status vocabulary | Platform configuration; storage only needs the code format (D30) |
| O16 | Per-link data in chains | **Deferred (D38).** Chain members are plain ordered refs |

---

## 1. Context and goals

The platform is a new annotation platform, similar to INCEpTION but built from
microservices. This service is its **storage service**: the single source of truth for
annotations.

- Users design annotation **layers** in a schema builder. Each layer definition holds the
  layer's behaviour and a generic, mostly flat **data schema** for annotation bodies.
- **Targets** can be texts, images or anything else. Storage doesn't interpret selectors
  (D21).
- **ML output** comes from the ML hub (LIF, one object per annotation). It's stored as
  ordinary annotations with a `generator` and a `suggested` status, then reviewed,
  corrected or accepted by humans (D22).
- Scale: a few million annotations.

The service **only stores**. Search and W3C publication are separate services that
consume events from this one:

- Storage is **synchronous**: it validates, is transactional, and keeps referential
  integrity.
- Indexing and W3C conversion are **asynchronous**, driven by events on NATS JetStream.

## 2. Architecture

```
                                   ┌──────────────────────────────┐
                                   │ Schema service               │
                                   │ layer definitions (immutable │
                                   │ versions), generated         │
                                   │ annotation JSON Schema       │
                                   └──────────────▲───────────────┘
                                                  │ (cached)
 clients / ML ──▶ ┌───────────────────────────────┴─────────────────┐
 import           │ Storage service (NestJS)                        │
                  │  validate → one transaction:                    │
                  │  annotation rows + outbox row                   │
                  │  PostgreSQL 16+                                 │
                  └───────────────┬─────────────────────────────────┘
                                  │ outbox relay
                                  ▼
                        NATS JetStream, stream ANNOTATIONS
                     ┌────────────┴─────────────┐
                     ▼                          ▼
          Search service                W3C publisher
          (own DB: facet values,        (filters on status/visibility, resolves
           full-text index)              layer, project and user URLs, converts
                                         to W3C, pushes to a W3C server)
```

**Dependencies of the storage service**

- **Schema service.** Owns the **layer definitions**, the single source of truth for each
  layer, in immutable versions (see [layer-schema-model.md](../ms-annotation-layer/layer-schema-model.md)).
  Storage needs **one thing** per layer version: the **generated annotation JSON
  Schema** (D28). It requests the annotation's `schemaUri` with
  `Accept: application/schema+json`, compiles the result with ajv, and caches it
  indefinitely. Storage never reads the layer definition itself.
- **Lookup services** (e.g. Trismegistos, Wikidata). Only involved for lookup fields with
  `verify: true`. How that existence check runs is still open (D20): an asynchronous ajv
  keyword during the write, or a checker service on NATS after it (section 5).
- **Auth hook.** Placeholder until the access-control decision. It takes the user
  context plus the loaded annotation (or the list filters) and returns allow/deny, or a
  filter for list queries.
- **NATS JetStream.** Receives events from the outbox relay. If NATS is down, writes
  keep working and events queue up in the outbox.

Storage has **no dependency on the collection service** (D21). It doesn't fetch document
text, and it doesn't check or resolve selectors.

**Modules:** `annotations`, `validation`, `integrations` (schema service client),
`outbox` (table and relay), `admin` (re-emit).

## 3. Data model

### Identifiers

All references to other services' resources are **canonical HTTPS URLs on one stable,
institute-owned identifier domain** (D23), e.g. `https://id.annophis.example/…`. They
never use internal hostnames.

| Column | Example |
|---|---|
| `projectUri` | `https://id.annophis.example/projects/evwrit` |
| `layerUri` | `https://id.annophis.example/layers/person-mention` |
| `schemaUri` | `https://id.annophis.example/layers/person-mention/3` |
| `creatorId`, `modifiedBy` | `https://id.annophis.example/users/7c1e…` |
| `generator` | `https://id.annophis.example/models/ner-grc/2.1` |
| `source_uri`, `documentUri` | `https://id.annophis.example/texts/p-oxy-123/versions/3`, `…/texts/p-oxy-123` |

- `schemaUri` identifies one **version of a layer definition**. `layerUri` is the
  unversioned layer URL, kept as its own column so queries can span all versions.
- Every URL can be requested by the services that need it, using content negotiation
  (`application/json`, `application/ld+json`, `application/schema+json`) or explicit
  format paths (for a layer version: `/definition`, `/schema`, `/context`, D46). A URL
  being dereferenceable doesn't make the data public; access control still applies.
- Storage stores these URLs only. It doesn't copy user names or other data from the
  owning services into annotations (D23).

### Annotations

One row per annotation: spans, document-level annotations, relations and chains. Each
has one schema-defined body, a status and a revision.

**Body shape.** The body is a flat JSON object whose fields are defined by the layer
definition. The generated JSON Schema sets `additionalProperties: false`, so a body can't
carry undefined fields. Lookup fields come in two forms (see
[layer-schema-model.md](../ms-annotation-layer/layer-schema-model.md)):

- `lookup-string`: the value is a plain string, e.g. `"Oxyrhynchus"`
- `lookup-ref`: the value is `{id, label}`, where `id` is the entity URI (used for
  filters and linked data) and `label` is a copy made when the value was chosen (used
  for facets, search and display without calling the lookup service)

```json
"identifier": [
  { "id": "https://www.trismegistos.org/person/12345", "label": "Aurelius Isidorus" }
]
```

There is **exactly one stored body** per annotation. The W3C publisher may turn it into
several W3C bodies, following the layer definition (D26).

**Provenance** (D27):

- `generator`: the model **version** that produced the annotation, as a URL (W3C
  `generator`). Null for annotations made by people.
- `originUri`: the **specific** origin, such as an ML hub run or job, or the source
  record of an import (W3C `via`). Optional.

```sql
-- ===== Storage service database =====

-- Annotations: spans, document-level, relations, chains
CREATE TABLE annotation (
  id            uuid PRIMARY KEY,
  project_uri   text NOT NULL,          -- canonical project URL
  layer_uri     text NOT NULL,          -- unversioned layer URL
  schema_uri    text NOT NULL,          -- versioned layer definition (layer URL + version)
  kind          text NOT NULL CHECK (kind IN ('span','document','relation','chain')),
  body          jsonb NOT NULL,         -- validated against schema_uri
  status        text NOT NULL,          -- platform status code (D30), constrained by the annotation schema
  creator_id    text NOT NULL,          -- user URL
  generator     text,                   -- model version URL; null = made by a person
  origin_uri    text,                   -- ML hub run / import source (W3C via); optional
  confidence    real,
  revision      int  NOT NULL DEFAULT 1,  -- optimistic locking + ETag + event ordering
  created_at    timestamptz NOT NULL,
  modified_at   timestamptz NOT NULL,
  modified_by   text NOT NULL           -- user URL
);
CREATE INDEX ON annotation (project_uri, layer_uri);
CREATE INDEX ON annotation (schema_uri text_pattern_ops);   -- exact + prefix (all versions)
CREATE INDEX ON annotation (generator) WHERE generator IS NOT NULL;
CREATE INDEX ON annotation (origin_uri) WHERE origin_uri IS NOT NULL;

-- Targets of span and document annotations (several rows = several separate regions)
CREATE TABLE annotation_target (
  annotation_id  uuid NOT NULL REFERENCES annotation(id) ON DELETE CASCADE,
  ordinal        int  NOT NULL,
  source_uri     text NOT NULL,     -- normalized by the client; what the selectors apply to
  document_uri   text,              -- optional, unversioned (see O12)
  selectors      jsonb,             -- null = whole resource; else array of selectors, stored as received
  covered_text   text,              -- optional, supplied by the client
  PRIMARY KEY (annotation_id, ordinal)
);
CREATE INDEX ON annotation_target (source_uri);
CREATE INDEX ON annotation_target (document_uri) WHERE document_uri IS NOT NULL;

-- Members of relations (from/to) and chains/groups (member, ordered)
CREATE TABLE annotation_ref (
  annotation_id      uuid NOT NULL REFERENCES annotation(id) ON DELETE CASCADE,
  role               text NOT NULL CHECK (role IN ('from','to','member')),
  ordinal            int  NOT NULL,
  ref_annotation_id  uuid NOT NULL REFERENCES annotation(id),  -- deleting a referenced annotation is always blocked (D29)
  PRIMARY KEY (annotation_id, role, ordinal)
);
CREATE INDEX ON annotation_ref (ref_annotation_id, role) INCLUDE (annotation_id);  -- see "Relations: queries and indexes"

-- Ids of deleted annotations: written in the same transaction as the delete,
-- so an id is never reused (D32) and GET on a deleted id can return 410
CREATE TABLE annotation_tombstone (
  id          uuid PRIMARY KEY,
  deleted_at  timestamptz NOT NULL,
  deleted_by  text NOT NULL             -- user URL
);

-- Transactional outbox: written in the same transaction as the change.
-- The CloudEvents library's reference table (#28, D43), the same in every service.
CREATE TABLE outbox (
  id             uuid PRIMARY KEY,          -- event id, used as Nats-Msg-Id → JetStream dedupe
  type           text NOT NULL,             -- event type = NATS subject, e.g. 'annophis.annotation.upserted'
  event          jsonb NOT NULL,            -- the finished CloudEvent (snapshot or tombstone)
  created_at     timestamptz NOT NULL DEFAULT now(),
  published_at   timestamptz,               -- null = not yet relayed
  attempts       int NOT NULL DEFAULT 0,    -- failed publish attempts
  last_error     text,
  claimed_until  timestamptz                -- lease while a relay is publishing it
);
CREATE INDEX ON outbox (created_at) WHERE published_at IS NULL;
```

### Targets and selectors

Storage treats selectors as **opaque** (D21). It's not storage's job to parse them.

- Every target has a **`source`** (`source_uri`), normalized by the client. Storage only
  checks that it's an absolute URL or URN.
- **`selectors`** is either absent, meaning the whole resource, or an array of
  selectors. Several selectors on one target are alternative descriptions of the same
  segment. Any selector type is accepted: `TextPositionSelector`, `TextQuoteSelector`,
  `FragmentSelector`, `SvgSelector`, `refinedBy` chains, canonical-citation selectors,
  and types we haven't thought of yet.
- Storage's only checks on selectors are:
  - each selector is a JSON object with a string `type`
  - the `type` is one the layer's annotation schema allows, if it restricts them (an
    `enum`, no parsing)
  - size limits
- Several separate regions are several targets, distinguished by `ordinal`.
- **`documentUri`** is optional. It's the unversioned identity of the text, used for
  "all annotations on this text, whatever the version". It only matters if texts get
  versions (O12). Storage can't derive it, so the client sends it when known.
- **`coveredText`** is optional and supplied by the client (e.g. the editor, which has the
  text). Storage stores it as received, and the search service uses it for full-text
  search and snippets. Storage doesn't check it against the document.
- How text offsets are counted (code points vs UTF-16 units, Unicode normalization) is a
  convention between clients and the text service (D37, [text-offsets.md](../reference/text-offsets.md)),
  not checked by storage.

### Annotation kinds

| Kind | Targets / refs | W3C export (by the publisher) |
|---|---|---|
| `span` | at least one target with selectors | `SpecificResource` with selector(s) |
| `document` | one target without selectors | plain `source` |
| `relation` | exactly one `from` ref and one `to` ref | annotation targeting annotations, with roles as an extension |
| `chain` | at least one `member` ref, ordered by `ordinal` | `List` or `Composite` target |

Which kinds a layer accepts is part of its annotation schema (`kind` as `const` or
`enum`). The layer definition may also say which layers a relation's endpoints must
belong to, and whether a chain is ordered; those are enforced by the editor in v1, not by
storage (D31). Storage always stores `ordinal`.

### Relations: queries and indexes

A relation is an annotation (`kind = relation`) with two rows in `annotation_ref`, one
with role `from` and one with role `to`. A chain is an annotation with *n* `member` rows,
ordered by `ordinal`. `annotation_ref` is therefore the platform's **edge table**.
There's no separate relation table, because relations need everything an annotation has
(a body, status, revision, provenance, events, W3C publication), and because chains don't
fit a `(from_id, to_id)` shape.

`ordinal` means different things in the two tables:

- in `annotation_target`: the position of a target in the annotation's list of targets
  (several targets for discontinuous spans, or text plus an image region), kept so the
  API and events return targets in the order they were sent
- in `annotation_ref`: the order of a chain's members; always 0 for `from` and `to`

The common relation queries:

| Query | How |
|---|---|
| relations starting (or ending) at annotation X | `annotation_ref WHERE ref_annotation_id = X AND role = 'from'` (or `'to'`) |
| the endpoints of relation R | the primary key `(annotation_id, role, ordinal)` |
| is X still referenced? (the delete check, D29) | `annotation_ref WHERE ref_annotation_id = X`, any role |
| all relations within document D (the editor's main read) | spans with a target on D → their refs → the relation annotations: two joins |
| all members of the chain(s) that X belongs to | `annotation_ref` twice: X → its chain(s) → all members (see "Chains" below) |
| multi-hop paths (chains of relations) | a recursive CTE |

```sql
-- all relation and chain annotations that touch document D
SELECT DISTINCT r.annotation_id
FROM annotation_target t
JOIN annotation_ref r ON r.ref_annotation_id = t.annotation_id
WHERE t.source_uri = $1;
```

**The index `(ref_annotation_id, role) INCLUDE (annotation_id)`** serves all of the
reverse lookups above:

- **Both filters in one index.** "Relations starting at X" filters on the referenced
  annotation *and* the role. With both columns in the index, PostgreSQL finds exactly the
  matching rows without filtering afterwards.
- **It still serves queries on `ref_annotation_id` alone**, such as the delete check and
  the document query above, because that's the first column. It replaces the
  single-column index, so there's no extra index to maintain.
- **Index-only scans.** `INCLUDE (annotation_id)` stores the relation's id in the index
  itself. The queries above only need that id, so PostgreSQL can answer from the index
  without reading the table rows. That's the part that matters most for the editor's
  document query, which visits many rows.

The gain per query is modest at this scale. Most annotations are referenced only a few
times, so even the old index was fast. But it costs nothing extra and keeps the editor's
main read path fast as relation layers grow.

**Chains: fetching all members from any member.** A chain is stored as a **hub**: one
chain annotation, with a `member` ref to each member. The members don't point at each
other.

```
            chain annotation C
          ┌──────┼──────┬──────┐
     member 0  member 1  member 2  member 3     (annotation_ref rows: C → span, ordinal)
       span A    span B    span C    span D
```

Starting from any member X, whether it's the first, the last or one in the middle, one
query returns the whole chain in order:

```sql
-- all members of every chain that X belongs to, in chain order
SELECT m.annotation_id AS chain_id, m.ordinal, m.ref_annotation_id AS member_id
FROM annotation_ref c
JOIN annotation_ref m
  ON m.annotation_id = c.annotation_id AND m.role = 'member'
WHERE c.ref_annotation_id = $1 AND c.role = 'member'
ORDER BY m.annotation_id, m.ordinal;
```

- **Step 1, X to its chain(s):** `ref_annotation_id = X AND role = 'member'`, answered
  from the `(ref_annotation_id, role) INCLUDE (annotation_id)` index alone.
- **Step 2, the chain to all its members:** the primary key
  `(annotation_id, role, ordinal)`, which returns them already sorted.
- The cost doesn't depend on where X sits in the chain, and barely on the chain's length.
  The members' targets and bodies are one more join on `annotation` and
  `annotation_target`.
- **Compared with a linked list** (each link pointing to the next, as in INCEpTION's chain
  layers): starting in the middle would mean walking forwards and backwards with a
  recursive query, one step per link, plus a reverse index for walking backwards.

**Trade-offs of the hub model**

- **An annotation can be in several chains**, e.g. in two different chain layers. The
  query then returns each chain; join on the chain annotation's `layerUri` to pick one.
- **Inserting a member in the middle** renumbers the `ordinal`s after it. In the API
  that's a `PUT` or `PATCH` of the chain with its new member list: one revision, one
  event. Concurrent edits of the same chain get a `412` conflict.
- **No data per link.** A chain's body describes the chain as a whole (e.g. the
  referent), but a link between two consecutive members can't carry its own features
  (O16).

Denormalization, such as storing the document's `source_uri` on relation annotations,
is deliberately **not** done. It would only be considered if the relations load check
(section 8) shows the document query is too slow.

### W3C properties that aren't stored here

These are handled by the W3C publisher, so storage doesn't need columns for them:

| W3C property | Source |
|---|---|
| `id` (public IRI) | minted by the publisher from the annotation uuid |
| `motivation`, body `purpose` | the layer definition, looked up once per layer version (D24) |
| `rights` | the project's rights settings; only needed for published annotations (D25) |
| `creator`, `generator` as agents | resolved from the user and model URLs; user data only with consent (D23) |
| `generated` | the time of publication |
| target `type` and `format` | the collection service, at publication time |
| several bodies | derived from the single stored body via the layer definition (D26), e.g. a comment field becomes a separate `TextualBody` with `purpose: commenting` |

## 4. API

The API is REST with JSON. Resources are flat: annotations are identified by uuid, and
the project is a property of the annotation (`projectUri`), not part of the path.
Errors use RFC 9457 `application/problem+json`.

### Annotations

| Method & path | Purpose | Notes |
|---|---|---|
| `POST /annotations` | create one | `projectUri` in the body; optional client-supplied `id` (see below). Returns `201`, `Location`, `ETag: "<revision>"` |
| `POST /annotations:batch` | bulk create (ML output, imports) | `{items: [...]}`, up to 1000 items; creates only, with the client-id rules per item (an existing id with the same content is `exists`); items may reference annotations created earlier in the same batch; one result per item; valid items committed together. Updates go through `PUT`/`PATCH` |
| `GET /annotations/{id}` | read one | `ETag` |
| `PUT /annotations/{id}` | full replace | requires `If-Match`; `412` on conflict; `projectUri` can't change |
| `PATCH /annotations/{id}` | partial update (JSON Merge Patch), e.g. `{"status":"accepted"}` | requires `If-Match` |
| `DELETE /annotations/{id}` | delete | requires `If-Match`; `409` while relations or chains still reference it (D29) |
| `GET /annotations?…` | list by exact filters | cursor pagination. This is not search: full text and facets are in the search service |

List filters, which can be combined:

| Parameter | Matches |
|---|---|
| `project=` | `projectUri` |
| `target=` | `source_uri` **or** `documentUri` (exact match) |
| `schema=` | `schemaUri`; add `&schemaPrefix=true` to match all versions of a schema |
| `layer=`, `kind=`, `status=`, `creator=`, `generator=` | the corresponding column |
| `origin=` | `originUri`, e.g. all annotations from one ML hub run |
| `ref=` | relations or chains that point at this annotation id (any role); with `kind=chain`, the chains it belongs to |
| `refTarget=` | relations or chains with a ref to an annotation whose target is this text (`source_uri` or `documentUri`): all relations on a document |

At least one of `project`, `target`, `schema`, `origin`, `ref` or `refTarget` is required, so an
accidental request can't scan every annotation.

### Limits (D34)

All configurable; these are the defaults.

| Setting | Default |
|---|---|
| items per `POST /annotations:batch` | 1000 |
| body size | 64 KB |
| targets per annotation | 100 |
| selectors per target | 50 |
| size of one target's selectors | 64 KB |
| refs per annotation (not in D34; bounds chains) | 1000 |
| HTTP request body | 10 MB |
| outbox: keep published rows | 7 days |
| JetStream retention of `ANNOTATIONS` | 30 days |
| max deliveries per event and consumer | 5 (with backoff) |

A request over a limit returns `413` (whole request too large, or more batch items than allowed:
problem type `too-many-items`) or `422` (an item or field over its limit, with a pointer to it and
code `too-large` or `too-many`). Environment variables: `LIMIT_BATCH_ITEMS`, `LIMIT_BODY_BYTES`,
`LIMIT_TARGETS`, `LIMIT_SELECTORS_PER_TARGET`, `LIMIT_SELECTOR_BYTES`, `LIMIT_REFS`, `MAX_REQUEST_BYTES`.

### Client-supplied ids (D32)

A create (`POST /annotations`, or an item in `POST /annotations:batch`) may include its
own `id`, a uuid. This makes retries safe: a job that crashed after writing 30,000 of
50,000 annotations can resume by sending the same items again.

- Jobs and imports derive ids **deterministically**, e.g. UUIDv5 of the run id and the
  prediction index, or of the source record.
- **The id doesn't exist yet:** the annotation is created normally (`201`).
- **The id exists with the same content:** success, without a new revision or event
  (`200`, or `status: "exists"` in a batch result). "Same content" compares the
  client-supplied fields (kind, project, schema, status, body, targets, refs, generator,
  origin), not storage's own fields (revision, timestamps).
- **The id exists with different content,** e.g. a reviewer has accepted or edited it
  since: `409` with problem type `annotation-exists` and the current revision (in a batch,
  that item's result). It's never overwritten. A resuming job treats this as "already
  done".
- Without an `id`, storage generates one, as before.
- Ids are never reused, also not after a delete: deleted ids are kept in
  `annotation_tombstone`, and a create with such an id returns `409`.

### Admin

| Method & path | Purpose |
|---|---|
| `POST /admin/re-emit` with `{project, layer?}` | write fresh snapshot events for every matching annotation, for reindexing or backfill |

## 5. Write pipeline

For each annotation:

```
1. authenticate + auth hook   (placeholder until the access-control decision)
2. validate     fetch the annotation schema for schemaUri (cached; Accept:
                application/schema+json) and validate the annotation with ajv
                (useDefaults: fills in the default status);
                generic structural checks: kind ↔ targets/refs, identifiers,
                selector shape, refs exist in the same project
3. commit       ONE transaction: upsert annotation (+revision), replace targets/refs,
                insert outbox row {subject, aggregate_id, revision, CloudEvent}
4. respond      201/200 + ETag
```

Storage doesn't normalize target URLs (that's the client's job), doesn't resolve
selectors or fetch text, and never reads the layer definition.

### Validation

Validation happens in storage, **synchronously, before commit**, so stored annotations
are always valid for everything storage can know (D28). Nothing is marked invalid later.
It has two parts.

**1. The annotation schema of the layer version.** The schema service generates one
JSON Schema per layer version that covers the whole annotation (see
[layer-schema-model.md](../ms-annotation-layer/layer-schema-model.md)). Storage requests `schemaUri` with
`Accept: application/schema+json`, compiles the schema once and caches it indefinitely,
since layer versions are immutable. The schema checks:

- `kind`: one of the kinds the layer allows
- `status`: one of the platform status codes the layer allows (D30); if a create
  request has none, ajv's `useDefaults` fills in the layer's default
- selector `type`s, if the layer restricts them
- the **body**: types, required fields, value lists, ranges, patterns, formats, multiple
  values, the `{id, label}` shape of `lookup-ref` values, and no undefined fields
  (`additionalProperties: false`)

On `PUT` and `PATCH`, the schema is applied to the resulting annotation, after the merge.

**2. Generic structural checks**, implemented once in storage and the same for every
layer. They protect storage's own data, not layer rules:

1. **Kind ↔ targets and refs:** see "Annotation kinds", e.g. a relation has exactly one
   `from` and one `to` ref.
2. **Targets:** each `source` is an absolute URL or URN; `documentUri`, if given, too.
   Selectors are objects with a string `type`. Size limits apply.
3. **References:** referenced annotations exist and belong to the same project.
4. **Identifiers:** `projectUri`, `schemaUri`, `creatorId`, `generator` and
   `originUri` are absolute URLs.
5. **Status** is a non-empty code (`^[a-z][a-z0-9-]*$`).
6. **Batch writes** are validated per item.

**Deleting** an annotation that a relation or chain still references is always blocked
with `409` (D29). The client deletes the relations and chains first.

**Not checked by storage, and where it happens instead (D31)**

| Rule | Where |
|---|---|
| granularity (spans on token or sentence boundaries) | the editor (snapping) and the ML preprocessing (aligning LIF offsets); storage has no text |
| relation endpoints in the right layers | the editor in v1; a generic custom ajv keyword (e.g. `x-refLayers`) can be added to the annotation schema later |
| selectors and `coveredText` matching the document | clients; storage doesn't interpret selectors (D21) |
| lookup values existing (`verify: true`) | still open (D20): an asynchronous ajv keyword during the write, or a checker service |
| quality rules across annotations (likely duplicates, conflicting overlaps) | optional checker services on NATS, which report issues but never change validity |

The editor and the ML preprocessing can run the same annotation schema before sending,
for instant feedback. Storage's check stays the authoritative one.

### Outbox relay

- The relay runs inside the storage service. In a loop, it selects unpublished outbox
  rows (`FOR UPDATE SKIP LOCKED`, oldest first, batches of 100) and publishes each to
  JetStream with `Nats-Msg-Id = outbox.id`. It then sets `published_at`.
- If NATS is down, rows queue up and writes are unaffected.
- **Clean-up:** an hourly task in storage deletes published rows older than 7 days, in
  small batches so it never holds long locks. The relay doesn't need published rows,
  because JetStream holds the events for 30 days. The 7 days are a safety net: they help
  diagnose "was this event published, and when?", and they allow recent events to be
  published again if the stream is ever lost, without a full re-emit. The outbox is not
  a history or audit log (that's O2). If the table ever grows very large, it can be
  partitioned by day.

### Dependencies at write time

- The **schema service** is only called the first time a layer version's annotation
  schema is needed. If it's unreachable and the schema isn't cached, the write fails
  with `503`.

## 6. Event contract

### Stream

- **JetStream stream `ANNOTATIONS`**, capturing `annophis.annotation.>` (D43: the NATS subject is the event `type`):
  - `annophis.annotation.upserted`: created, updated or re-emitted
  - `annophis.annotation.deleted`: tombstone
- **Retention:** 30 days. Anything older is replayed with `POST /admin/re-emit`, not from
  the stream.
- **Deduplication:** JetStream's duplicate window catches relay retries
  (`Nats-Msg-Id = outbox.id`). Duplicates outside that window are handled by the
  consumers' revision check.
- Project and layer are not in the subject, because URIs aren't safe as subject tokens.
  Consumers that care about one project filter in code, on `data.projectUri`.

### Envelope: CloudEvents 1.0 (JSON, structured mode)

```json
{
  "specversion": "1.0",
  "id": "0b9e…",
  "type": "annophis.annotation.upserted",
  "source": "/ms-annotation",
  "subject": "7f3c…",
  "time": "2026-09-25T10:15:00Z",
  "datacontenttype": "application/json",
  "dataschema": "https://id.annophis.example/events/annotation-upserted/v1.json",
  "data": { }
}
```

| Attribute | Meaning |
|---|---|
| `id` | `outbox.id` |
| `subject` | annotation id |

No extension attributes (D44): the revision, project and layer are in `data`, and
consumers read them there.

### Payloads

- **`annophis.annotation.upserted`**: `data` is the **full snapshot**, in exactly the same JSON
  that `GET /annotations/{id}` returns: annotation fields, targets (with `coveredText`
  when supplied), and refs.
- **`annophis.annotation.deleted`**: a tombstone,
  `data = {id, projectUri, layerUri, revision, deletedAt, deletedBy}`. Its revision is the last
  revision plus one. When several annotations are deleted together (a future bulk
  delete), each gets its own tombstone.

### Consumer rules

1. Each consumer service uses a **durable pull consumer** (e.g. `search-indexer`,
   `w3c-publisher`) with explicit acknowledgement.
2. **Idempotency:** consumers store the last seen revision (`data.revision`) per annotation id and
   ignore events at or below it. Tombstone revisions are kept for at least the retention
   period, so a late upsert can't bring a deleted annotation back.
3. Annotation ids are never reused.
4. **Failures:** a message is redelivered up to 5 times with backoff. After that the
   consumer publishes it to `annophis.deadletter.<consumer>` and acknowledges it, so one bad
   event can't block the stream. Dead letters are monitored.
5. **Replay:** a consumer rebuilds its state by triggering `re-emit`. Those events pass
   through the same idempotency rules.

### Versioning

- `dataschema` points to a JSON Schema for each event type.
- Changes are additive only: new optional fields.
- A breaking change gets a new type (e.g. `annophis.annotation.upserted.v2`), published in
  parallel during the migration.

## 7. Error handling

| Status | When |
|---|---|
| `400` | malformed JSON (`about:blank`); malformed query or path parameters (`invalid-parameters`, `errors: [{parameter, code, message}]`); a list request without `project`, `target`, `schema`, `origin`, `ref` or `refTarget` (`missing-filter`); a garbled cursor (`invalid-cursor`) |
| `404` | the annotation doesn't exist |
| `410` | the annotation existed and was deleted (its id is in `annotation_tombstone`) |
| `409` | deleting an annotation that relations or chains still reference (D29), changing `projectUri`, or creating a client-supplied `id` that already exists with different content (problem type `annotation-exists`) |
| `409` `write-conflict` | a deadlock or write conflict with a concurrent request (e.g. two batches with overlapping client ids): nothing of the request was stored; send it again (safe with client-supplied ids) |
| `412` | the `If-Match` revision is stale |
| `413` | the request is larger than the configured limit, or a batch has more items than allowed (`too-many-items`) |
| `422` | validation failed (`validation-failed`): `errors: [{pointer: "/body/entityType", code?, message}]`, including invalid refs (`ref-not-found`, `ref-other-project`, `ref-self`) and size limits (`too-large`, `too-many`) |
| `428` | `If-Match` missing on `PUT`, `PATCH` or `DELETE` |
| `503` + `Retry-After` | the schema service is unreachable and the annotation schema isn't cached |

- **Batch writes** return `200` with one result per item: `{index, status: created | exists | failed,
  id?, revision?, problem?}`, where `problem` is the document the single endpoint would return for that
  item (pointers relative to the item). Valid items commit in one transaction; each item runs in a
  savepoint, so a failing item never takes the others down. A deadlock with another request aborts the
  whole batch with `409 write-conflict` (nothing stored); sending it again is safe.
- **Relay** failures are retried with backoff and never affect writes. Alerts fire on the
  number of unpublished outbox rows and on the age of the oldest one.

## 8. Testing

- **Unit:** validation against generated annotation schemas (allowed kinds, status
  values with the default filled in, selector type restrictions, bodies, validation
  after a merge patch), the generic structural checks (kind ↔ targets/refs, identifiers,
  selector shape, unknown selector types passing through unchanged), the snapshot and
  event mapper.
- **Integration**, with Testcontainers running real PostgreSQL and NATS:
  - annotation and outbox rows commit atomically, including rollback on validation
    errors
  - `If-Match` conflicts
  - retried creates with client-supplied ids: same content succeeds without a second
    revision or event, different content returns `409`
  - deletes blocked while an annotation is referenced
  - a deleted id lands in `annotation_tombstone`: `GET` returns `410`, and re-creating it returns `409`
  - the relay's `SKIP LOCKED` behaviour and deduplication
  - re-emit
- **Contract:** every emitted event is validated against its `dataschema`; the OpenAPI
  spec is generated from NestJS and checked in CI.
- **Fakes:** a stub HTTP server for the schema service, serving fixed annotation schemas
  by content negotiation.
- **Load checks**, each with a latency budget:
  - a batch of 1000 annotations
  - a list by `target` for one document with about 5,000 annotations
  - **relations:** load one document with about 5,000 spans plus 2,000 relations and
    chains (the editor's "open a document" read), and the reverse lookup "relations
    starting at X" on a database seeded to the expected total size (a few million
    annotations)

  The relations check is there to:
  - **measure the editor's main read path at realistic size before optimizing.** It
    shows whether the two-join query is fast enough, so denormalization is only added if
    the numbers ask for it.
  - **confirm the query plans** use the `(ref_annotation_id, role)` index, including
    index-only scans, with `EXPLAIN (ANALYZE, BUFFERS)`.
  - **catch regressions in CI.** A later schema or query change that drops the index from
    the plan, or slows the document read, fails the check instead of reaching production.

## 9. Operations

- **Deployment:** one container image, PostgreSQL 16 or later, and NATS with JetStream
  (a single node at first, a 3-node cluster when needed). Configuration through
  environment variables, including the canonical identifier domain and its mapping to
  internal service addresses.
- **Health:** `/health/live`, and `/health/ready`, which checks the database only. NATS
  being down doesn't make storage unready, since the outbox buffers events.
- **Metrics (Prometheus):** request latency and errors, validation failures, outbox
  backlog and age, relay errors, cache hit rates.
- **Migrations:** versioned SQL (e.g. `node-pg-migrate`).
- **Stack:** TypeScript / NestJS, ajv for JSON Schema validation.

## 10. Out of scope for this spec

- The search service and the W3C publisher (separate specs). Design notes gathered so far
  are in the [decision log](decision-log.md).
- The schema service: layer definitions and the generators. The proposal is in
  [layer-schema-model.md](../ms-annotation-layer/layer-schema-model.md). Storage only depends on the generated
  annotation schema.
- Access control. Only the hook is designed here; see
  [access-control-options.md](archive/access-control-options.md).
- History and versioning. Storage keeps the current state and a `revision` counter; history
  is a separate service, built later (D35, [history-service.md](../ideas/history-service.md)).
  Dataset releases are export jobs (D36).
- Re-anchoring annotations to new document versions.
- Background jobs (model runs, imports, exports) and bulk clean-up of ML suggestions.
  They belong to a platform-wide jobs service; see [jobs-service.md](../ideas/jobs-service.md).
- Dense layers (see the appendix).

---

## Appendix A — Dense layers (optional, not in v1)

Kept as a documented option (D22). The ML hub produces LIF, one object per annotation,
and nothing in the platform produces dense arrays today. ML output is therefore stored as
ordinary annotations in v1. Dense layers can be added later if token-level output
(POS, lemmas on every token) becomes a volume problem.

**The idea.** One record per (document version × layer × producer run), holding aligned
arrays of token offsets and labels. It's written in bulk, read-only, and replaced as a
whole. Human corrections and accepted suggestions are ordinary annotations that point at
the dense layer they override. Overlays pointing at a superseded layer are "needs
review", which is a plain query.

**What it would add**

```sql
CREATE TABLE dense_layer (
  id             uuid PRIMARY KEY,
  project_uri    text NOT NULL,
  layer_uri      text NOT NULL,
  source_uri     text NOT NULL,          -- versioned document
  producer       text NOT NULL,          -- model version URL
  run_id         text NOT NULL,
  state          text NOT NULL CHECK (state IN ('active','superseded')),
  created_at     timestamptz NOT NULL,
  token_offsets  int4[] NOT NULL,        -- start,end pairs
  labels         jsonb NOT NULL          -- {"pos": [...], "lemma": [...]} aligned with tokens
);
CREATE UNIQUE INDEX ON dense_layer (source_uri, layer_uri) WHERE state = 'active';

ALTER TABLE annotation
  ADD COLUMN overrides_dense_layer_id uuid REFERENCES dense_layer(id);
```

- **API:** `POST /dense-layers` (a new run becomes active, the previous one superseded),
  `GET /dense-layers/{id}`, `GET /dense-layers?target=…&layer=…`.
- **Event:** `anno.dense.activated`, a thin event
  (`{id, projectUri, layerUri, source_uri, producer, runId, supersededId}`), because
  dense arrays can exceed NATS's default 1 MB message limit.
- **Layer property:** `densePolicy` (`read-only`, `curated`, `suggestions`), enforced
  outside storage like the other layer rules.
- **Validation:** offset and label arrays aligned; labels in the layer's tag set.

## Implementation notes (phase 1, 2026-12)

- The service is `ms-annotation` in the annophis monorepo (`apps/ms-annotation`), a plain
  NestJS app without crouton. It uses the platform's `ServiceAuthGuard`, contracts and
  domain types, and no message bus until the events phase.
- The database schema is hand-written SQL in
  `apps/ms-annotation/prisma/migrations/<timestamp>_name/migration.sql` (Postgres schema
  `ms_annotation`), applied with
  `prisma migrate deploy`. It follows section 3 of this document (CHECK constraints,
  partial indexes, `text_pattern_ops`; the `INCLUDE` relation index in phase 2).
  `prisma/schema.prisma` is generated from the database with `prisma db pull` and never
  edited; `prisma migrate dev` is never used. Prisma model and field names are the
  database names; the mapper converts them to the camelCase API (D39).
- Small additions to the SQL of section 3: `confidence` is `double precision` instead
  of `real` (so 0.9 round-trips exactly through JSON) with a 0–1 CHECK; ids default to
  PostgreSQL 18's `uuidv7()` (time-ordered, which keeps cursor pagination roughly in
  creation order); `status` has a CHECK on the code format; timestamps are
  `timestamptz(3)`; `selectors` must be a JSON array.
- Phase 1 accepts kinds `span` and `document`; `relation` and `chain` arrive in phase 2.
- Base-schema validation failures return 422 (`validation-failed`), malformed JSON 400.
- Callers are authenticated by the platform's `ServiceAuthGuard`: the gateway's
  `X-Internal-Token` for users, `X-Api-Key` for services. `creatorId`/`modifiedBy` are
  `USER_URI_BASE` + the Keycloak user id, or `SERVICE_CALLER_URI` for services (API keys
  don't identify the calling service yet). Authorization (O1) is still the allow-all hook.

## Implementation notes (phase 2, 2026-12)

- **Refs in the API:** `refs: [{ role: 'from' | 'to' | 'member', annotationId }]` next to `targets` (default
  `[]`). Chain members are ordered by array position (stored as `ordinal`); responses list `from`, `to`, then
  members. A retried create with `from`/`to` swapped counts as the same content.
- **Kind rules** (shared Zod schema): relations and chains have no targets; a relation has exactly one `from` and
  one `to`; a chain has at least one member, each listed once; spans and documents have no refs.
- **Ref checks** (service, in the write transaction): referenced annotations exist, are in the same project and
  aren't the annotation itself → otherwise 422 `validation-failed` with `ref-not-found`, `ref-other-project` or
  `ref-self`. The foreign key catches a referenced annotation deleted concurrently (mapped to the same 422).
- **Delete while referenced (D29):** 409 `annotation-referenced` with `referencedBy` (up to 100 ids); a ref added
  concurrently makes the delete hit the foreign key, mapped to the same 409. Deleting a relation or chain removes
  its refs.
- **List filters:** `ref=<id>` (any role; with `kind=chain` it is the chain lookup) and `refTarget=<uri>`
  (relations and chains with a ref to an annotation targeting that text, versioned or not). Both count as main
  filters.
- **Parameter errors:** malformed query or path parameters are 400 `invalid-parameters` with
  `errors: [{ parameter, code, message }]`; body errors stay 422 `validation-failed` (section 7).
- **Relations load check** (`nx run ms-annotation-backend:load-check`, on demand): 5,000 spans, 2,000 relations
  and 100 chains of 5 on one document, plus 20,000 spans and 5,000 relations elsewhere (~32,000 annotations).
  Measured on a developer laptop (PostgreSQL 18 in Testcontainers): document read through the API (`refTarget`,
  2,100 results in 3 pages) **275 ms**; `ref=X` **9 ms**; `ref=X&kind=chain` **12 ms**. "Relations starting at X"
  and "chains of X" use `annotation_ref_ref_annotation_id_role_idx`. The document-read SQL uses a hash join with
  a sequential scan of `annotation_ref` at this size (a quarter of the spans match, so that is the cheaper plan);
  whether it switches to the index at a few million annotations is for the phase 6 load checks. No
  denormalization needed.

## Implementation notes (phase 3, 2026-12)

- **Limits (D34):** configurable through env (see "Limits"), checked by one function on every write
  (create, `PUT`, `PATCH` on the merged result, every batch item); every violation is reported at once.
  Added beyond D34: refs per annotation (1000) and the HTTP request size (10 MB).
- **Batch (`POST /annotations:batch`):** creates only (P3-1); `{items}` in, `{results}` out, one result per
  item in order (P3-2, P3-3). Items run in order in one transaction, each in a savepoint (P3-4), so a
  validation, ref or conflict failure, or a unique/foreign-key violation from a concurrent writer, fails that
  item only. Items may reference annotations created earlier in the same batch; a ref to a later or failed
  item is `ref-not-found` (P3-5). More than `LIMIT_BATCH_ITEMS` items → 413 `too-many-items`. The single
  `POST /annotations` and every batch item share one create path, so they behave identically.
- **Batch load check** (`nx run ms-annotation-backend:load-check`, developer laptop, PostgreSQL 18 in
  Testcontainers): 1000 new spans **3.6 s**; the same 1000 re-sent (all `exists`) **1.5 s**; 500 spans plus
  500 relations between them **2.5 s**.
