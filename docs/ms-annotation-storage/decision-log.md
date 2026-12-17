# Decision Log — Annotation Platform Storage

A running record of design questions, the options we considered, what was chosen and
why. Superseded ideas stay here so the reasoning isn't lost. New discussion points are
added here first. The current agreed design is in
[annotation-storage-design.md](annotation-storage-design.md).

**Status values:** Decided · Postponed · Superseded · Open

| # | Topic | Status |
|---|---|---|
| D1 | Storage and search technology | Decided (refined by D14) |
| D2 | Annotation format: W3C or internal | Decided |
| D3 | Dense ML layers | Superseded by D22 (kept as an option) |
| D4 | Annotation kinds in v1 | Decided |
| D5 | Access control | Postponed |
| D6 | History and versioning | Decided by D35 |
| D7 | Search features in v1 | Decided |
| D8 | Where documents live | Decided (refined by D21) |
| D9 | Where schemas live | Decided |
| D10 | Languages and full-text search | Decided |
| D11 | Implementation stack | Decided |
| D12 | Search implementation | Decided (now applies to the search service) |
| D13 | Target and selector model | Superseded by D21 |
| D14 | Architecture: single store or event split | Decided |
| D15 | Where body validation happens | Decided |
| D16 | API shape: nested or flat | Decided |
| D17 | Referencing other services' resources | Decided |
| D18 | Event contract | Decided |
| D19 | Errors, testing and operations | Decided |
| D20 | Schema model and generators | Proposed |
| D21 | Opaque selectors, client-supplied covered text | Decided |
| D22 | Dense layers optional, not in v1 | Decided |
| D23 | Canonical URLs and resolving identifiers | Decided |
| D24 | Motivation and purpose | Decided |
| D25 | Rights | Decided |
| D26 | One stored body, several W3C bodies | Decided |
| D27 | Provenance: generator and origin_uri | Decided |
| D28 | Storage validates with one generated annotation schema | Decided |
| D29 | Deleting referenced annotations: always block | Decided |
| D30 | Status: platform-wide codes | Decided |
| D31 | Where layer rules are enforced | Decided |
| D32 | Client-supplied annotation ids | Decided |
| D33 | Background jobs in a platform-wide jobs service | Decided (direction) |
| D34 | Limits and retention defaults | Decided |
| D35 | History in a separate service, later | Decided |
| D36 | Dataset releases as export jobs | Decided |
| D37 | Text offset convention | Decided |
| D38 | Deferred: re-anchoring, dense search, text versioning, per-link chain data | Decided |
| D39 | API naming: camelCase JSON | Decided |
| D40 | Database schema in SQL; Prisma generated from it | Decided |
| D41 | Workspace generated with Nx; tsdown; NestJS 12 | Decided |
| D42 | CloudEvents bus as a new library next to `libs/events` | Superseded by D43 |
| D43 | CloudEvents library replaces `libs/events`; event names `annophis.<entity>.<verb>` | Decided |
| D44 | No extension attributes on events; domain data only in `data` | Decided |
| D45 | Layer parts and versioning: a change to valid data or meaning is a new version | Decided |
| D46 | Layer URIs: version URL, `latest`, format paths, public context | Decided (revises D23) |
| D47 | Lookups validated by shape only | Decided (settles D31's lookup row) |
| D48 | Dates as EDTF | Decided |
| D49 | JSON-LD context scoped to the body type; reserved field names | Decided |
| D50 | Storage validates the layer schema with ajv | Decided (changes roadmap phase 4) |
| D51 | Schema service: plain NestJS, no crouton | Decided |
| O1–O17 | Open discussion points | Only O1 open for storage; others closed, deferred or moved to other specs |

---

## D1 — Storage and search technology

**Question.** We want to store JSON objects (similar to W3C annotations), search on
`$schema` and target URIs, filter and facet on body properties, and build a faceted
search UI. Scale: a few million records. Is there a single storage provider for this?

**Options considered**

- **Meilisearch as the only store.** Rejected. It's a very good search layer but not a
  system of record:
  - writes are asynchronous tasks, with no transactions and no read-your-writes
  - filterable attributes must be configured up front, and changes trigger a reindex
  - facets are basic (capped counts, numeric min/max)
  - backups are dumps or snapshots
- **Columnar stores (ClickHouse, DuckDB).** Rejected. They're built for analytical scans
  over append-only data; document CRUD and full text are weak.
- **Triplestore as the main store.** Rejected. Faceted aggregation and full text are weak
  spots, usually fixed by bolting on Elasticsearch, which brings back two systems.
- **MongoDB with Atlas Search, or OpenSearch as the only store.** Possible, but not
  preferred.
- **PostgreSQL** (jsonb, extracted fields, facet side table, optionally ParadeDB
  `pg_search`). Chosen.

**Decision.** PostgreSQL. D14 later split search into its own service, but PostgreSQL
remains the storage database. (The original write-up, `storage-recommendation.md`, was
removed on 2026-10-09 because later decisions overruled most of it; this entry keeps its
reasoning.)

## D2 — Annotation format: W3C or internal

**Question.** Should we store W3C Web Annotations, or an internal format? Annotation
platforms also need a lot of management data (review status, public/private, …).

**Options considered**

- A. **Pure W3C**, with management data as extension properties inside the annotation.
- B. **W3C plus an envelope**: a canonical W3C annotation, with management data in a
  separate envelope next to it. This was my first recommendation, because W3C is strong
  where targets get complex (text and image selectors, refinedBy, multiple targets).
- C. **Internal format**, with W3C only as an output view.
- D. **Hybrid by layer**: W3C for normal annotations, compact storage for dense layers.

**Decision.** C: an internal format plus a W3C output. The driver is ML workflows that
produce dense output such as POS tags, for which W3C JSON-LD is verbose and clumsy.

**Conditions**

- The internal target model only allows target types that map to W3C selectors, so the
  W3C export is lossless.
- Dense layers are stored differently from hand-made annotations (see D3).
- The W3C output is produced by the W3C publisher (D14), not by storage.

**Notes carried forward**

- Some management data has a W3C equivalent and is exported as such: `creator`,
  `generator`, `created`, `modified`, `motivation`, `rights`.
- The JSON-LD `profile` media-type parameter describes serialization, not the body
  schema. Don't confuse the two.
- The W3C Web Annotation Protocol doesn't define search, not even by target. The nearest
  standard is the IIIF Content Search API 2.0.

## D3 — Dense ML layers

**Question.** How do we store high-volume ML output such as a POS tag on every token?

**Question asked:** how do users work with dense output: read-only, curated per token,
or as suggestions? **Answer:** a mix, depending on the layer or project.

**Decision.** An overlay model:

- The **dense base layer** is the raw ML output. It's one record per (document version ×
  layer × producer run), with aligned arrays of offsets and labels. It's written in bulk,
  read-only, and replaced as a whole.
- **Corrections and accepted suggestions** are sparse annotations that override the base
  (`overrides_dense_layer_id`).
- The **effective view** is the base with the overlay applied.
- Re-running a model replaces the base only. Human corrections stay, and those pointing
  at a superseded layer are flagged as "needs review".
- The behaviour of each layer (read-only, curated, suggestions) is set by layer policy.
  Where that policy lives is still open (O3).

## D4 — Annotation kinds in v1

**Decision.** All four: span, document-level, relation, and chain/group.

- They share one annotation record, with a `kind` field.
- Relations and chains require referential integrity. Whether deleting a referenced
  annotation is blocked or cascades is set per layer. This needs a transactional
  database, which supports choosing PostgreSQL.
- The W3C mapping for each kind is in the design doc.

## D5 — Access control

**Status.** Postponed; to be discussed with colleagues.

The full discussion is in [access-control-options.md](archive/access-control-options.md). The
leading candidate is project-scoped permissions (or roles) in the JWT, checked by a
shared library in each service. The gateway only validates tokens.

**Meanwhile, storage assumes a pluggable auth hook.** It receives the user context plus
the loaded annotation (or the list filters), and returns allow/deny, or a filter for
list queries. Every annotation carries `project_uri` and `creator_id`, so any later
scheme can filter on them.

## D6 — History and versioning

**Status.** Postponed.

**Options for later**

- full revision history, where any earlier state can be viewed or restored
- an audit event log (append-only events, no full copies)
- current state only
- named project snapshots, such as dataset releases for citation

**Meanwhile**

- every annotation has a `revision` counter, also used for optimistic locking, ETags and
  event ordering
- `created_at`, `modified_at` and `modified_by` are recorded
- all writes go through one write path, so a history table can be added without API
  changes
- the event stream already carries every change for its retention period, which a future
  audit service could consume

## D7 — Search features in v1

**Decision.** Filters with facet counts, and full-text search.

**Not in v1:** numeric and date histograms, and search inside dense layers (CQL-style
corpus queries).

**Implications**

- facet values are extracted from the fields a schema marks as facetable
- the annotated text (`covered_text`) is stored so it can be searched
- facet counts must respect the visibility filter

## D8 — Where documents live

**Decision.** A separate collection service owns documents and their immutable versions.

- Storage refers to them by `document_uri` (unversioned) and `source_uri` (versioned).
- At write time, storage fetches the text to check selectors and derive `covered_text`.
  The text is cached, since versions are immutable.
- When a new document version appears, existing annotations stay on their old version.
  Re-anchoring them is a separate, later tool.

*Superseded detail:* the early notes used `document_id` / `document_version_id` columns
and stored prefix and suffix. These were replaced by the URIs, and the W3C publisher now
derives prefix and suffix.

## D9 — Where schemas live

**Decision.** A separate schema service owns schemas.

- Each annotation references an immutable schema version (`schema_uri`).
- Storage fetches, compiles and caches each schema version.
- Search indexing is driven by field flags (facetable, searchable). The flag vocabulary
  is still open (O4).
- Schema evolution means a new version. Existing annotations keep their version.

## D10 — Languages and full-text search

**Answer.** Modern languages, Ancient Greek and Latin, and other scripts: all of them.

**Decision** (for the search service):

- The default is language-neutral: Unicode tokenisation, lowercasing, diacritic folding
  (`unaccent`), and trigrams for partial and fuzzy matching.
- An optional per-field language setting enables stemming where a stemmer exists.
- Both folded and exact forms are searchable, which diacritic-sensitive scholarly
  queries need.

## D11 — Implementation stack

**Decision.** TypeScript / NestJS. ajv for JSON Schema validation, and jsonld.js for the
W3C conversion.

## D12 — Search implementation

**Options considered**

1. **Plain PostgreSQL:** a facet value table, `tsvector` with `simple` + `unaccent`,
   and `pg_trgm`. Chosen.
2. PostgreSQL + ParadeDB `pg_search` (BM25, ICU tokeniser, fast aggregations). Kept as
   the upgrade path.
3. PostgreSQL + a derived Meilisearch or OpenSearch index. Rejected at the time as two
   systems with a sync pipeline.

**Decision.** Option 1, behind an internal `SearchBackend` interface so option 2 can be
swapped in without changing clients.

*Since D14, this applies to the **search service's** own database, not to storage.* With
the event split, option 3 becomes much cheaper, because the sync pipeline exists anyway.

## D13 — Target and selector model

This decision was worked out over several rounds of review.

**Decision**

- A target is a normalized `source_uri` plus a `selectors` jsonb column.
  - No selectors (`null`) means the whole document.
  - Several selectors are alternative descriptions of the same segment.
  - Several regions are several targets, distinguished by `ordinal`.
- There is no selector-type column; each selector has its own `type`.
- Supported selectors: TextPosition, TextQuote, Fragment, Svg, refinedBy, and a custom
  **canonical-citation selector** (CTS URN or DTS reference). Storage resolves a citation
  to a TextPosition alternative when it can.
- `covered_text` is kept, for full-text search and snippets. Without it, every search
  would have to fetch document texts from the collection service.
- `text_range int4range` with a GiST index was **dropped for v1**. Documents are mostly
  short, so overlap checks happen in the service. It can be added later from the stored
  selectors.

*Superseded:* separate columns for `selector_type`, `start`, `end` and `region`, and a
separate whole-document property.

## D14 — Architecture: single store or event split

**Question** (the user's proposal). Instead of one service that stores and searches,
make storage a service with one purpose and add a search API and a W3C annotation server
as separate services. After a write, a message goes onto a bus. Search listeners index
the annotation according to the project schema. A W3C listener converts published or
reviewed annotations and adds them to a W3C server. Storage is synchronous; indexing and
W3C conversion are asynchronous.

**Assessment.** A good direction, provided that:

- there's a **transactional outbox**, since a direct dual write loses events on a crash
- replay is possible through a **re-emit** command
- events carry **full snapshots** with a revision, and consumers are idempotent
- deletes produce **tombstones**
- the search index holds `project_uri`, `creator_id` and `status`, so it can apply
  visibility filters
- the editor reads from storage directly, so users always see their own writes; only
  search lags

The existing limited W3C servers (Miiify, AnnoSearch) may be good enough as the target
of the W3C publisher.

**Options considered for the transport**

| Option | Note |
|---|---|
| Postgres outbox + `pg-boss` | my recommendation: no new infrastructure |
| **NATS JetStream** | **chosen**: a small single binary with persistent streams and replay, shareable by future services |
| RabbitMQ | fine, but more to operate |
| Kafka | too heavy for this scale |
| Keep a single service | rejected |

**Decision.** Event split with NATS JetStream. The first spec covers the storage service
and the event contract. The search service and the W3C publisher get their own specs.

## D15 — Where body validation happens

**Question.** Should the storage endpoint validate the annotation body, or should that
happen somewhere else?

**Decision.** In storage, synchronously, before commit:

- storage is the source of truth, and invalid data can't be rejected once it's
  propagated
- there are many writers (UI, ML pipelines, imports), and storage is the one path they
  all use
- writers get an immediate `422`
- the schema service owns the definitions; storage enforces them with cached, compiled
  schemas
- clients may reuse the same JSON Schema for user-experience feedback only
- quality rules across annotations go to asynchronous checker services on NATS

## D16 — API shape: nested or flat

**First proposal:** everything under `/projects/{p}/…`, so that a gateway could check
roles from the URL alone.

**User feedback.** Retrieval must work by project, by target and by schema. Annotations
have uuids, and updating one shouldn't require the project id.

**Decision.** Flat resources: `/annotations/{id}`, `/dense-layers/{id}`. The project is a
property of the annotation, and `project`, `target`, `schema` and more are list filters.
Fine-grained auth happens in the service, which reads `project_uri` from the loaded
annotation.

## D17 — Referencing other services' resources

**Options.** Store the project as a uuid (and accept a URI in the API), or store
`project_uri`.

**Decision.** `project_uri`, consistent with `schema_uri`, `document_uri` and
`source_uri`. As a consequence, `layer_id` also became `layer_uri`.

`project_uri` is a top-level property, **never part of the body**, so a user schema can't
define or override it.

## D18 — Event contract

**Decision.**

- CloudEvents 1.0 envelope in structured JSON
- subjects `anno.annotation.upserted`, `anno.annotation.deleted`, `anno.dense.activated`
- project and layer as extension attributes, not in the subject, because URIs aren't safe
  as subject tokens
- full snapshots for annotations; thin events for dense layers, because of size
- revision-based idempotency
- dead-letter subjects for events that keep failing
- additive-only changes to the event schemas

**Why CloudEvents and not another format** (discussed 2026-09-28)

- NATS is the transport and CloudEvents is the event format inside the message, so the
  two complement each other. The CloudEvents spec has a NATS protocol binding.
- Our bus usage is simple, and CloudEvents is well defined, transport-independent and
  has a JS/TS SDK.
- A custom envelope would redefine the same fields without the tooling.
- Avro or Protobuf with a schema registry are overkill at this scale.
- AsyncAPI isn't an alternative but a documentation spec for channels and messages. It
  may be useful later, if several teams consume the events.
- Conclusion: no further investigation of formats needed.

Details are in the design doc. *Superseded:* the subjects
`annotations.<project>.<layer>.{upserted|deleted}` and `dense.<project>.<layer>.replaced`.

## D19 — Errors, testing and operations

**Decision.** As in the design doc:

- RFC 9457 errors
- Testcontainers with PostgreSQL and NATS for integration tests
- contract tests on events and OpenAPI
- readiness depends on the database only, not on NATS
- Prometheus metrics, including outbox backlog and age

## D20 — Schema model and generators (proposed, 2026-09-29)

> *Revised by D45–D49 (2026-12-16).* The details below are partly outdated: lookups are now
> `lookup-ref` objects `{id, label}`, not URI strings with `@type: @id`; existence checks
> are dropped (D47); search flags are postponed (O17); the context is type-scoped (D49).
> The current model is in the proposal.

> Worked out in [layer-schema-model.md](../ms-annotation-layer/layer-schema-model.md): layer and field
> properties, conversion rules (including `lookup-string` versus `lookup-ref`), and an
> application diagram.

**Question.** Is JSON Schema rich enough to describe data schemas? Could a high-level
schema builder (primitives number, string, boolean and text; validation options;
multiple values; lookup services) feed a converter that produces JSON Schema for
internal data exchange and JSON-LD for the W3C annotation context?

**Assessment.** Yes, provided the **high-level model is the source of truth** and JSON
Schema and JSON-LD are generated from it.

- JSON Schema (draft 2020-12, ajv) covers validation of flat bodies: types, ranges,
  patterns, formats, enums, arrays for multiple values (`minItems`, `maxItems`,
  `uniqueItems`), `required`, and `if`/`then`.
- It can't express:
  - whether a lookup value exists (needs an async check)
  - platform metadata: facetable, searchable, widget, tag-set hierarchy, multilingual
    labels
  - meaning (the IRIs), which is what JSON-LD adds
  - rules involving other data

**Proposal**

- The schema service owns the high-level model, in immutable versions.
- Generators produce:
  - JSON Schema, for storage validation
  - a JSON-LD `@context`, for the W3C publisher
  - search index config, from the facetable and searchable flags
  - UI form config
- Mapping rules:
  - `multiple` → an array, and `@container: @set`
  - `lookup` → a URI string, and `@type: @id`
  - primitives → `xsd:` datatypes
- IRIs per field: a generated default, with optional mapping to existing vocabularies
  (schema.org, Dublin Core, CIDOC-CRM, LAWD, SNAP-DRGN).
- Lookup existence checks: an async ajv keyword, or a checker service on NATS.

**Alternative: LinkML.** One YAML model with generators for JSON Schema, JSON-LD, SHACL
and TypeScript. It's proven, but Python-based and more than flat schemas need.
Recommendation: build our own small model (inspired by INCEpTION's layers and features)
and borrow LinkML's conventions. Reconsider if schemas become richer.

**Worked example.** The high-level model:

```yaml
schema: person-mention
version: 3
fields:
  - { name: name, type: string, required: true, searchable: true, iri: https://schema.org/name }
  - { name: role, type: string, enum: [sender, recipient, mentioned], facetable: true, iri: https://vocab.example/role }
  - { name: identifier, type: lookup, service: trismegistos-people, multiple: true, iri: https://schema.org/sameAs }
```

The generated JSON Schema:

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://schemas.example/person-mention/3",
  "type": "object",
  "required": ["name"],
  "additionalProperties": false,
  "properties": {
    "name":       { "type": "string", "minLength": 1 },
    "role":       { "enum": ["sender", "recipient", "mentioned"] },
    "identifier": { "type": "array", "uniqueItems": true,
                    "items": { "type": "string", "format": "uri",
                               "pattern": "^https://www\\.trismegistos\\.org/person/" } }
  }
}
```

The generated JSON-LD context:

```json
{
  "@context": {
    "name":       "https://schema.org/name",
    "role":       "https://vocab.example/role",
    "identifier": { "@id": "https://schema.org/sameAs", "@type": "@id", "@container": "@set" }
  }
}
```

## D21 — Opaque selectors, client-supplied covered text (2026-10-01)

**User remark.** Storage must accept any selector, including SVG selectors and types we
haven't thought of yet. It's not storage's job to parse selectors. For each target,
storage receives a normalized target URI and a set of selectors.

**Decision**

- Selectors are stored **as received**. Storage only checks that each is an object with
  a string `type`, that the type is in the layer's optional `selectorTypes` allowlist
  (a string comparison), and size limits.
- The client sends a normalized `source`. Storage only checks it's an absolute URL or
  URN.
- **`covered_text`** is optional and **supplied by the client**. Options considered: the
  search service derives it from the collection service (my recommendation), the client
  supplies it (**chosen**), or drop it.
- As a result, storage has **no dependency on the collection service**: no text fetch,
  no text cache, no selector or citation resolution, and no `503` for an unreachable
  collection service.
- The layer property `targets: [text, image]` is replaced by an optional
  `selectorTypes` list.

*Supersedes D13* (storage resolving text selectors and citation selectors, and deriving
`covered_text`). Checking that selectors and covered text match the document could
later be an asynchronous checker service.

## D22 — Dense layers optional, not in v1 (2026-10-01)

**Context.** The ML hub ([annophis-mlhub](https://github.com/GhentCDH/annophis-mlhub))
accepts LIF requests, runs a pipeline of annotators, and returns enriched LIF to the
caller. LIF is one object per annotation, about as verbose as W3C. The hub has no
storage or review workflow. Nothing in the platform produces dense arrays.

**Options:** remove dense layers (my recommendation), **keep them as an optional design,
not in v1 (chosen)**, or keep them in v1.

**Decision**

- ML output is stored as **ordinary annotations**: `generator` = model version,
  `origin_uri` = the run, `status` = `suggested` (or the layer's default), written
  through `POST /annotations:batch`. A correction is an update; acceptance is a status
  change.
- The dense design (table, endpoints, event, `overrides_dense_layer_id`,
  `densePolicy`) moves to an appendix of the design doc, as an option for later if
  token-level output becomes a volume problem.
- Bulk clean-up of unreviewed suggestions after a re-run is an open point (O13).

*Supersedes D3* for v1.

## D23 — Canonical URLs and resolving identifiers (2026-10-01)

> *Revised by D46 (2026-12-16):* the explicit format paths of a layer version are
> `/definition`, `/schema` and `/context` (not `/json` and `/json_ld`), and the context no
> longer carries the W3C layer properties.

**Question.** Identifiers stored in annotations (layer, project, user, schema) aren't
necessarily public. A W3C publisher must translate them into public data: public URIs,
datatypes, user names. Should that data be copied into annotations, or should the owning
services resolve their identifiers? And should identifiers be URNs or URLs?

**Decision**

- **Principle:** storage keeps stable identifiers only. **Each owning service resolves
  its own identifiers**, and the W3C publisher does the translation. Publishing is
  asynchronous, so these dependencies delay publication but never block writes.
- **URLs, not URNs:** identifiers are canonical HTTPS URLs on **one stable,
  institute-owned identifier domain** (e.g. `https://id.annophis.example/…`), never
  internal hostnames. Services request them directly; no URN resolver is needed. Inside
  the cluster, configuration can map the base URL to internal addresses.
- **Formats:** content negotiation (`application/json`, `application/ld+json`,
  `application/schema+json`), **and** explicit format paths such as `/json` and
  `/json_ld`, for clients that can't set `Accept`. For example, a layer version URL
  returns the layer definition, its generated JSON Schema or its JSON-LD context.
- **No user data is copied into annotations.** Names change, and copies of personal data
  in millions of rows are a GDPR problem. A user URL returns only the public profile the
  user has consented to.
- **Exception:** values that must be frozen at annotation time are stored, such as the
  `lookup-ref` label copy.
- **Public annotation IRIs** are minted by the publisher from the uuid.
- A dereferenceable URL isn't automatically public; access control still applies.

## D24 — Motivation and purpose (2026-10-01)

**Question.** W3C `motivation` (per annotation) and `purpose` (per body) aren't stored.
Should they be copied into each annotation, or taken from the layer?

**Decision.** Both are **layer properties** (`motivation`, optional `bodyPurpose`) in the
layer definition. They aren't copied into annotations: `schema_uri` points at an
immutable layer version, so the value can't drift. The W3C publisher looks them up once
per layer version and caches them. A per-annotation motivation, chosen from a list the
layer allows, can be added later if a layer needs several (e.g. commenting and
questioning).

## D25 — Rights (2026-10-01)

**Decision.**

- Every **project** can define its rights statement or rights options (e.g. CC BY 4.0,
  CC0).
- Only **published** annotations need a statement. The W3C publisher takes it from the
  project and refuses to publish without one.
- **No `rights` column on annotations for now.** (I had suggested an optional rights URL
  on the annotation, so a published license can't change silently when the project
  setting changes. Rejected for now.)

## D26 — One stored body, several W3C bodies (2026-10-01)

**Decision.** The application creates exactly one body per annotation, following the
data schema of the active layer. That stays.

Use cases for several W3C bodies (a tag plus a comment, an entity link plus a type,
alternative readings as a W3C `Choice`, one body per language) are covered by separate
annotations, multi-value fields or `lookup-ref` fields.

The **W3C publisher may turn one stored body into several W3C bodies**, following the
layer definition. For example, a `lookup-ref` field becomes a `SpecificResource` body
with `purpose: identifying`, and a free-text note field becomes a `TextualBody` with
`purpose: commenting`.

## D27 — Provenance: generator and origin_uri (2026-10-01)

**Decision.**

- **`generator`**: the model **version** as a URL (W3C `generator`), e.g.
  `https://id.annophis.example/models/ner-grc/2.1`. Null for annotations made by people.
- **`origin_uri`**: the **specific** origin (W3C `via`), such as an ML hub run or job, or
  the source record of an import. Optional. It supports bulk operations on one run and
  repeated imports without duplicates.
- Both are list filters (`generator=`, `origin=`).

## Other W3C properties (reviewed 2026-10-01)

- **Handled by the publisher:** the public `id`, `generated`, `creator` and `generator`
  expanded to agents (users only with consent), `audience` (possibly from visibility),
  and the target resource's `type` and `format` (from the collection service).
- **Body `format`, `language`, `textDirection`** don't apply. Bodies are structured
  JSON, not `TextualBody`. Field language is in the layer definition.
- **Target format matters, but not to storage.** TextPosition offsets only mean
  something for one exact representation (plain text vs TEI XML), which `source_uri`
  must identify. The offset-counting convention is O14.
- **Not needed:** `styleClass`/`stylesheet`, `renderedVia`, `state` (versioned
  `source_uri` covers it), `bodyValue`, `canonical`.

## D28 — Storage validates with one generated annotation schema (2026-10-02)

**User remark.** Storage only needs to validate annotation bodies. It requests a JSON
Schema from the schema service by content negotiation. It has no knowledge of
selectors and no text, so it can't check the granularity a layer defines. It shouldn't
load the whole layer definition. But stored annotations must always be valid,
synchronously: nothing that looks valid now and is marked invalid later by another
service.

**Assessment.** Some layer rules can be expressed in JSON Schema (allowed kinds, status
values with a default, selector types), others can't (granularity, relation endpoint
layers, lookup existence).

**Decision**

- The schema service generates a JSON Schema per layer version for the **whole
  annotation**, with the body schema nested inside. It constrains `kind`, `status`
  (with `default`), selector `type`s and the body.
- Storage requests `schema_uri` with `Accept: application/schema+json`, caches the
  schema indefinitely, and validates with ajv (`useDefaults` fills in the default
  status). That's storage's only use of the schema service. It never reads the layer
  definition.
- Storage also keeps its **generic structural checks**, which protect its own data: kind
  ↔ targets and refs, references existing in the same project, identifier and selector
  shape.

*Replaces* the earlier design in which storage read layer properties (`kinds`,
`selectorTypes`, `statusValues`, `defaultStatus`, `relation`, `deletePolicy`). It
refines D15 and settles O3 for storage.

## D29 — Deleting referenced annotations: always block (2026-10-02)

**Options:** always block (recommended), always cascade, or let the client choose with
`?cascade=true`.

**Decision.** Always block: `DELETE` returns `409` while relations or chains reference
the annotation, and the client deletes those first. No silent data loss. The layer
property `deletePolicy` is removed.

## D30 — Status: platform-wide codes (2026-10-02)

**Question.** Should a status be a URI or a code?

**Decision**

- Status is a **short code** (e.g. `suggested`, `accepted`, `rejected`, `curated`) from
  **one platform-wide vocabulary**, so the review workflow means the same thing in every
  layer.
- A layer can restrict the codes it uses and set a default. Both end up in the generated
  annotation schema as an `enum` with a `default`.
- Codes map to labels, and optionally to IRIs, in the vocabulary. They're translated
  only when something is published (in line with D23). W3C has no status property.
- Who owns the vocabulary is open (O15).

## D31 — Where layer rules are enforced (2026-10-02)

**Decision**

| Rule | Enforced by |
|---|---|
| kind, status, selector types, body | storage, synchronously, through the annotation schema (D28) |
| granularity | the editor (snapping) and the ML preprocessing (aligning LIF offsets) |
| relation endpoint layers | the editor in v1. A generic custom ajv keyword (`x-refLayers`) can be added to the annotation schema later |
| lookup existence | never checked by validation; only the shape of the value (D47) |
| quality rules across annotations | optional checker services that report issues and never change validity |

The editor and the ML preprocessing use the same annotation schema for feedback before
sending. Defaults can also be set during ML preprocessing, but ajv's `useDefaults`
already covers the default status.

**Also discussed: a comment field in W3C.** A comment written together with the
annotation is exported as a separate `TextualBody` with `purpose: commenting` (D26), so
generic W3C clients display it. In the W3C model every body relates to the target, not
to the other bodies. A later comment *about* the annotation, by someone else, is a
separate annotation targeting the first one (`motivation: commenting` or `replying`).

## D32 — Client-supplied annotation ids (2026-10-05)

**Question.** A job that writes 50,000 annotations and crashes halfway must be able to
resume without creating duplicates. How?

**Decision.** Creates may include a client-supplied uuid `id`. Jobs and imports derive it
deterministically (e.g. UUIDv5 of the run id and the prediction index).

- A new id is created normally.
- An existing id with the same content is a success, without a new revision or event.
- An existing id with different content (e.g. already reviewed) returns `409`
  `annotation-exists` and is never overwritten. A resuming job treats it as done.
- Ids are never reused: deleted ids are kept in an `annotation_tombstone` table, and `GET`
  on a deleted id returns `410`.

*Rejected:* storage always assigns ids, leaving duplicate detection to jobs (e.g. via
`origin_uri`).

## D33 — Background jobs in a platform-wide jobs service (2026-10-05)

**User remark.** Bulk deletions are postponed until model runs are implemented. A model
run producing 50,000+ annotations takes a while, so it must be a background process, and
the application needs job management. Can it use NATS JetStream, which the platform
already has?

**Decision (direction)**

- Job management doesn't belong in storage. A **platform-wide jobs service** handles
  model runs, imports, exports and re-emits. Storage keeps its synchronous API, and jobs
  call it in batches.
- **Built on NATS JetStream:** a work-queue stream for dispatch, a KV bucket for live state
  and progress, and a small jobs table in the jobs service's Postgres for history and
  queries. pg-boss was considered; NATS was chosen because it's already in the stack.
- **Model-run order:** stage and validate the results first, filter out predictions that
  match reviewed annotations, then clean up the previous run's unreviewed suggestions and
  write the new ones. A failed run leaves the old suggestions untouched.
- O13 (bulk clean-up in storage) is postponed until then.

Details are in [jobs-service.md](../ideas/jobs-service.md), which is out of scope for the storage
spec.

## D34 — Limits and retention defaults (2026-10-05)

**Decision.** Accepted as configurable defaults:

- batch size: 1000 items
- body ≤ 64 KB, ≤ 100 targets per annotation, ≤ 50 selectors per target, selectors
  ≤ 64 KB per target
- outbox: published rows deleted after 7 days by an hourly clean-up task
- JetStream retention of `ANNOTATIONS`: 30 days
- max 5 deliveries per event, with backoff, then the dead-letter subject

**Why the outbox is cleaned up.** Published rows aren't needed for delivery, because
JetStream holds the events. Without clean-up, the table would keep a row for every change
to every annotation, forever. The 7 days are a safety net for diagnosis and for
republishing recent events if the stream is lost. The outbox is not a history log (O2).

## D35 — History in a separate service, later (2026-10-05)

**Options:** a revision table in storage, written in the same transaction (my first
recommendation); a separate history service consuming the event stream, from the first
release (my recommendation once the user suggested a service); the same service built
later (**chosen**); or current state only.

**Decision**

- History lives in a **separate history service** that stores the snapshots from
  `ANNOTATIONS` events. Storage keeps only the current state and `revision`.
- It's **not in the first release.** Accepted consequence: changes made before it
  exists, and older than the 30-day stream retention, are lost. On its first start it can
  initialize from a `re-emit`.
- Minimal design: consumer, `annotation_revision` table, two read endpoints, gap
  detection, no history for deleted unreviewed suggestions. Details in
  [history-service.md](../ideas/history-service.md).
- Event contract change: the `annotation.deleted` tombstone now includes `deleted_by`.

## D36 — Dataset releases as export jobs (2026-10-05)

**Decision.** Dataset releases are export jobs in the [jobs service](../ideas/jobs-service.md),
producing immutable files (e.g. deposited with a DOI), not named snapshots inside storage.

## D37 — Text offset convention (2026-10-05)

**Question.** Do character offsets differ between W3C/Python and JavaScript, given that a
text service stores all texts in NFC? Tests with Ancient Greek documents gave identical
offsets.

**Answer.** NFC removes encoding differences. Code points (W3C, Python) and UTF-16 units
(JavaScript) only differ for characters above U+FFFF, which Greek and Latin never use but
papyrological editions occasionally might (Ancient Greek Numbers, Ancient Symbols, Coptic
Epact Numbers, Egyptian Hieroglyphs).

**Decision.** Platform convention: offsets count **Unicode code points over the NFC text**
from the text service. JavaScript clients convert with a shared helper. **No impact on
storage**, which stores selectors as received (D21). Details, failure scenarios and the
proposal are in [text-offsets.md](../reference/text-offsets.md).

## D38 — Deferred: not in v1, can be added later (2026-10-05)

These can be added later without breaking the storage API or data:

| # | Topic | What it would add to storage later |
|---|---|---|
| O8 | Re-anchoring to new document versions | nothing in storage itself: a job reads annotations of the old version and writes updated targets through the normal API |
| O9 | Search inside dense layers | nothing in storage: a search-service feature, and dense layers are optional anyway (D22) |
| O12 | Text versioning | already prepared: `document_uri` is optional on targets |
| O16 | Per-link data in chains | an optional `body` column on `annotation_ref`, or links modelled as relation annotations |

## D39 — API naming: camelCase JSON (2026-10-05)

**Question.** TypeScript and Prisma use camelCase; the design used snake_case JSON. Is
that a problem?

**Decision.** The storage API (requests, responses, event payloads) uses **camelCase**
JSON fields: one convention across the TypeScript libraries, the API and the W3C model.
Database columns stay snake_case. Query parameters are short camelCase names (`project`,
`target`, `schema`, `schemaPrefix`, `origin`, …). Problem-document extensions too
(`currentRevision`).

**Also confirmed:** references to other services stay full URIs (D17, D23). Storing UUIDs
with a resolver was considered and rejected: not all references are ours (schema
versions, models, import sources, external targets), the size gain is small, and the
conversion would be needed everywhere.

## D40 — Database schema in SQL; Prisma generated from it (2026-10-09)

**Revises** the plan's earlier choice to let Prisma define the schema (Prisma-native:
enums instead of CHECK constraints, no partial or `INCLUDE` indexes).

**Decision.**

- The database schema is **hand-written SQL**: `apps/annotation-storage/prisma/migrations/NNNN_name/migration.sql`,
  following the design's DDL exactly (CHECK constraints, partial indexes,
  `text_pattern_ops`, `INCLUDE` indexes).
- **`prisma migrate deploy`** applies the files in order and records them by checksum.
  No extra migration tool (dbmate was considered).
- **`prisma db pull`** generates `schema.prisma` from the database; **`prisma generate`**
  builds the client. `schema.prisma` is never edited by hand, so Prisma model and field
  names are the database names (`annotation_target`, `project_uri`); only the repository
  and mapper see them. A one-time `@map` rename to camelCase was considered and rejected.
- **`prisma migrate dev` is never used**: it generates SQL from `schema.prisma` and would
  drop what Prisma can't express.
- An integration test compares the committed `schema.prisma` with what `db pull` produces
  from the migrations, so a forgotten `db pull` is caught.
- Small additions to the design's SQL: ids default to PostgreSQL 18's `uuidv7()`;
  `confidence` is `double precision` (so 0.9 round-trips exactly); `status` has a CHECK on
  the code format; timestamps are `timestamptz(3)`.

## D41 — Workspace generated with Nx; tsdown; NestJS 12 (2026-10-09)

**Revises** the plan's earlier hand-written workspace configuration and tsup + SWC build.

**Decision.**

- The workspace and projects are **generated with Nx generators**:
  `create-nx-workspace --preset=apps` (integrated monorepo, one root `package.json`),
  `@nx/nest:app` (with Vitest), `@nx/js:lib`. Hand-written configuration only where no
  generator exists (tsdown, Docker Compose, CI).
- The NestJS app is built with **tsdown** instead of webpack (Nx's default for Nest) or
  tsup. tsdown reads `emitDecoratorMetadata` from tsconfig (Oxc), so no SWC is needed;
  Vitest on Vite 8 emits it too. Nx has no tsdown executor yet, so it runs through
  `nx:run-commands`, as in `nrwl/nestjs-template`.
- `nrwl/nestjs-template` was reviewed and used as a reference for the tsdown wiring, not
  as the base (it uses npm, Jest, NestJS 11, CommonJS, no database).
- **NestJS 12**: generated as 11 by `@nx/nest`, upgraded with `pnpm up`. `@nx/nest` 23.3
  and `nestjs-zod` 5.5 still declare NestJS ≤ 11; their peer ranges are allowed in
  `pnpm-workspace.yaml`. NestJS 12 is ESM-only, so the app is bundled as ESM.

---

## D42 — CloudEvents bus as a new library next to `libs/events` (2026-12-15)

**Revises** the CloudEvents proposal (#28) and the storage roadmap's phase 5, which put the
new bus in `libs/events` and replaced today's `EventBus` and `withEntityEvents` with it.

**Decision.** Phase 5 creates a **new library** (`libs/cloudevents`, working name) for the
CloudEvents envelope, `defineEvent`, the minimal bus interface, the outbox core with its
Postgres adapter, and the opt-in Nest wiring. `libs/events` stays as it is: after #27 no
service uses it, but it keeps compiling and its NATS integration test keeps running.

**Why.** The platform is still experimental. Keeping both lets the team try the CloudEvents
approach next to the current one before choosing. Separate streams (`ANNOTATIONS` versus
`ANNOPHIS`) keep them apart on one NATS server. Whether `libs/events` stays long-term is
point 5 of #28's decisions, made after the evaluation.

**Superseded by D43** (2026-12-15): the new library replaces `libs/events`.

## D43 — CloudEvents library replaces `libs/events`; short event names (2026-12-15)

**Revises** D42 and the naming in the CloudEvents proposal (#28).

**Decision.**
- `libs/cloudevents` (working name) **replaces** `libs/events`. Its PR removes `libs/events` and
  what depends on it: `eventEnvelope` and `EntityChangedEvent` in `libs/contracts`,
  `createEventBusMock` in `libs/testing`, the `events:integration` CI step and the old `ANNOPHIS`
  stream; `docs/events.md` is rewritten.
- The CloudEvents `type` and the NATS subject are **the same string**, `annophis.<entity>.<verb>`
  (e.g. `annophis.annotation.upserted`); one stream per domain captures `annophis.<entity>.>`;
  dead letters go to `annophis.deadletter.<consumer>` (as in the storage design's consumer rules), kept in a stream `DEADLETTERS`.
- A delete event carries the annotation's last revision + 1.

**Why.** Everything is still in a test phase and `libs/events` has only been used in tests, so
keeping both buys nothing (the user, 2026-12-15). One name instead of a type plus a shorter
subject removes a conversion rule every producer, in every language, would have to follow. The
reverse-DNS prefix CloudEvents recommends (`be.ugent.ghentcdh.annophis.…`) only matters when
events cross organizations; Annophis runs its own NATS, so `annophis.` is unique enough, and the
old `ANNOPHIS` stream that claimed `annophis.>` disappears with `libs/events`.

## D44 — No extension attributes on events (2026-12-15)

**Revises** the storage event envelope (§6 of the design) and the CloudEvents proposal (#28),
which gave storage events the extension attributes `revision`, `projecturi`, `layeruri` and
`reason`.

**Decision.** Storage events carry no extension attributes. Revision, project and layer are read
from `data`, where they already are. The library allows extensions only for metadata that applies
to every event regardless of its content (e.g. `traceparent` for tracing, later); domain data
always goes in `data`.

**Why.**
- The attributes repeated what `data` already holds, and readers took storage-specific fields for
  part of the platform format.
- They saved no work: in structured mode the whole event is one JSON body, so reading
  `event.data.revision` costs the same as `event.revision`.
- NATS can't filter on them: JetStream consumers filter only on the subject. Filtering by type is
  done with the subject (= `type`, D43); filtering by project happens in the consumer's code.

**Later, if needed:** `reason` (`write` or `re-emit`) is the only one that added information not in
`data`, for a consumer that must ignore re-emits (e.g. notifications). Adding an attribute is a
non-breaking change, so it waits for such a consumer. Content filtering at scale would put a
project token in the NATS subject, not in an attribute.


## D45 — Layer parts and versioning (2026-12-16)

**Question.** Layer definitions are immutable and annotations point at one version. Should
a label or widget change create a new version? Should a change that keeps old data valid
(e.g. required → optional)? Should data schema and layer be separate resources?

**Decision**

- A layer definition has four parts: **metadata** (identity, label, state), **rules**
  (kinds, selector types, status values, granularity, relation endpoints, motivation, body
  type, IRI base), **fields** (the body's data schema) and **presentation** (labels,
  widgets, order, help). A fifth part, **workflow** (e.g. `densePolicy`), is empty in v1.
- **Rule:** a change creates a new version when it changes which annotations are valid, or
  what they mean. Rules and fields are versioned; metadata, presentation and workflow are
  edited in place. Every data change is a new version, also a compatible one: one plain
  rule is clearer for users than compatible versus breaking.
- The generated annotation schema contains no labels or descriptions, so presentation
  changes never change it.
- Changes go into a **draft** (no version number, editable). Publishing assigns the next
  number and freezes it. Only published versions have a schema and a context.
- No automatic migration. Storage accepts any published version; the editor offers a manual
  update to the latest version.

**Rejected: separate data-schema and layer resources.** Storage validates the whole
annotation (D28), including layer rules such as status values, so `schema_uri` would have to
name two versions. One versioned layer is simpler, and nobody needs reusable bodies yet.

## D46 — Layer URIs and formats (2026-12-16)

**Decision**

- `…/layers/<slug>`: the layer (metadata, presentation, version list, latest version);
  mutable.
- `…/layers/<slug>/<n>`: version *n*, which is the `schema_uri`. Immutable.
- Format paths `…/<n>/definition`, `…/<n>/schema` and `…/<n>/context`. They are the
  reliable form and every link uses them; the generated schema's `$id` is the `/schema`
  path. Content negotiation on `…/<n>` stays as a convenience (D23), with `Vary: Accept`
  and `Content-Location`.
- `…/layers/<slug>/latest` redirects (`303`) to the latest published version. Annotations
  always store a numbered version; storage doesn't follow redirects when it fetches a schema.
- `…/layers/<slug>/draft`: the draft, for the builder.
- The context URL is public (no login, CORS, `application/ld+json`) and is never removed,
  because published W3C annotations refer to it. It holds only the context; the W3C publisher
  reads `motivation`, `bodyPurpose` and `bodyType` from `/definition`.

## D47 — Lookups validated by shape only (2026-12-16)

**Decision.** Validation never checks whether a lookup value exists. It only checks the
shape: for `lookup-ref`, `id` is a URI matching the optional `valuePattern` and `label` is a
non-empty string. The field property `verify` is dropped. Storage never depends on an
external service being up; the editor's autocomplete only offers existing values.

## D48 — Dates as EDTF (2026-12-16)

**Decision.** A `date` field holds an EDTF string, with `edtfLevel` 0 or 1 (default 1, which
allows negative years and uncertain or approximate dates). The generated schema checks it
with a regex `pattern`, not a custom ajv format, so it stays portable. The widget controls
how dates are entered. Level 2 isn't supported. `format: date` (RFC 3339) was rejected:
it can't express BCE, year-only or uncertain dates.

## D49 — JSON-LD context scoped to the body type (2026-12-16)

**Problem.** A context applies to the whole document: a field `source` would redefine
`target.source`, and an undefined one would take the W3C meaning.

**Decision**

- The generated context defines only the body type, with the field terms in a JSON-LD 1.1
  **type-scoped context**. `lookup-ref` and `enum` values get property-scoped contexts.
- Every layer has a body type: `bodyType`, or a default from the layer slug. The type term is
  the slug in PascalCase.
- Field names `id`, `type` and `purpose` are reserved; the builder refuses them.
- Consumers need a JSON-LD 1.1 processor (jsonld.js supports it).


## D50 — Storage validates the layer schema with ajv (2026-12-16)

**Question.** The storage roadmap (phase 4) planned to convert the layer schema to Zod with
`zod-from-json-schema`, expecting a compiled and cached validator to be faster. D11 and D28
said ajv.

**Decision.** ajv. Zod keeps validating storage's base contract; ajv then validates the layer
schema (draft 2020-12, ajv-formats, `useDefaults`). Each schema is compiled once and cached per
`schemaUri`.

**Why.** ajv compiles a schema into a JavaScript function, so a cached ajv validator is the
fast path the converter was meant to give. It supports every keyword the generator emits, and
a published schema can't be changed to fit a converter's limits later. Storage changes:
[phase 4 notes](plans/phase-4-notes.md).

## D51 — Schema service: plain NestJS, no crouton (2026-12-16)

**Decision.** The schema service is a plain NestJS app in the annophis monorepo, like storage.
Crouton isn't used in the platform services: it was added to them as a demo. It may be used in
the overarching app for its CRUD screens.

**Why.** Drafts, immutable versions and multi-valued field definitions don't fit crouton's
relational CRUD, and crouton's admin UI isn't wanted for the services.

---

## Open discussion points

| # | Topic | Notes |
|---|---|---|
| O1 | Access control | **Waiting** for the discussion with colleagues; see D5 and [access-control-options.md](archive/access-control-options.md). Storage keeps its pluggable auth hook meanwhile |
| O2 | History and versioning | **Closed** by D35 and D36 |
| O3 | Where layer configuration lives | **Closed for storage** (D28: storage only uses the generated annotation schema; D29: delete always blocks). Remaining question, where the editor and the W3C publisher get layer rules, belongs to the schema-service spec |
| O4 | Field flag vocabulary for schemas | **Schema-service spec.** Not blocking storage |
| O5 | Concrete numbers | **Closed** by D34 |
| O6 | Search service spec | **Search-service spec.** Facet extraction, full text (D10, D12), visibility filtering, how relations and chains are indexed. Not blocking storage |
| O7 | W3C publisher spec | **W3C publisher spec.** Publication rules (status, visibility, rights per D25), which W3C server, updates and unpublishing, field-to-body mapping (D26). Not blocking storage |
| O8 | Re-anchoring | **Deferred** (D38) |
| O9 | Search inside dense layers | **Deferred** (D38) |
| O10 | Schema model (D20) | **Schema-service spec.** Own model versus LinkML, field IRI policy, definition format. Not blocking storage |
| O11 | Lookup values | **Schema-service spec.** `lookup-ref` stores `{id, label}`; label refresh policy open. Not blocking storage |
| O12 | Text versioning | **Deferred** (D38). `document_uri` stays optional |
| O13 | Bulk clean-up of ML suggestions | **Postponed** until model runs are implemented (D33). Options in [jobs-service.md](../ideas/jobs-service.md) |
| O14 | Offset counting convention | **Closed** by D37 |
| O15 | Platform status vocabulary | **Platform configuration.** Owner and initial codes. Storage only needs the code format (D30). Not blocking storage |
| O16 | Per-link data in chains | Chains are stored as a hub: a chain annotation with ordered member refs, so any member finds the whole chain in one indexed query. Links between consecutive members can't carry their own features (e.g. anaphoric, cataphoric, apposition, bridging). Needed for linguistic research on reference and for NLP gold-standard data; not needed for prosopography, entity linking or networks, where the chain is a cluster with a chain-level body. Options if needed: each link as a relation annotation, grouped by the chain; or an optional `body` on `annotation_ref`. Status: **deferred** (D38) |
| O17 | Where search configuration lives | **Postponed** (2026-12-16); the first schema-service implementation leaves search out. The current proposal puts search flags in the layer definition (`facetable`, `searchable`, `sortable`, `language`, `matching`), which causes three problems: (1) layer versions are immutable and annotations point at one (`schema_uri`), so making a field a facet would create a new layer version without any change to the data; (2) layer URIs are global and annotations carry `project_uri` separately, so several projects can use one layer and may want different facets; (3) with PostgreSQL (D12) the search service can index every value that could be a facet, by field `type`, so choosing facets becomes a query-time choice (e.g. `facets=role,identifier.label`) rather than an indexing choice. Direction: a search service reads layer definitions from the schema service and owns its own index config; how a UI uses the index (facets shown, order, sort) is a project or interface setting. Still to decide: whether data-level hints stay in the layer definition, e.g. the content `language` of a field (also useful for JSON-LD `@language` and the editor) or an index hint for `string` fields (`keyword`, `fulltext`, `none`). Revises D7, D9 and the search part of D20 once settled; feeds O6 |
