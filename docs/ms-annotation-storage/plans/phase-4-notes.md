# Annotation Storage — Phase 4 Notes (layer schema validation with ajv)

> **Status (2026-12-17):** notes for roadmap phase 4, which is postponed. Not filed as an issue; written as one, so "this issue" below means these notes. Related: [roadmap](2026-10-05-annotation-storage-roadmap.md) · [layer schema model](../../ms-annotation-layer/layer-schema-model.md) · issue [#32](https://github.com/GhentCDH/annophis/issues/32).

## Context

The schema service generates one **annotation JSON Schema** per published layer version
(layer schema proposal, D28, D45–D49). Storage validates every write with it. Storage
doesn't do this yet: layer validation is roadmap phase 4, which is postponed. This issue
lists what storage needs, and what changes compared to the roadmap.

**Repo:** `/home/flamsens/Code/annophis` (GhentCDH/annophis), app `apps/ms-annotation`.

## 1. Validate the layer schema with ajv, not `zod-from-json-schema` (D50)

The roadmap (Validation row, phase 4) planned to convert the layer schema to Zod with
`zod-from-json-schema` and combine it with the base contract (`.and()`). **Changed:**

- Zod keeps validating storage's own base contract (`libs/contracts/src/lib/ms-annotation/`).
- **ajv** (draft 2020-12, `ajv/dist/2020`, with `ajv-formats` and `useDefaults: true`)
  validates the layer schema, after the Zod check.
- Each schema is compiled once (`ajv.compile`) and the compiled function is cached per
  `schemaUri` (`lru-cache`). Published versions never change, so cache entries never go
  stale.

**Why:** ajv compiles a schema into a JavaScript function, so validation with a cached
schema is as fast as it gets. It is the reference implementation of JSON Schema and
supports every keyword the generator uses (`$ref`/`$defs`, `const`, `enum`, `format: uri`,
`default`, long regex `pattern`s for EDTF). With a converter, the generator would be limited
to the keywords the converter supports, and a published schema can't be fixed later.

## 2. `status` optional on create, filled in by the layer's default

`annotationFields.status` is required today, so the layer's `defaultStatus` is never used.

- On **create** (`POST /annotations` and creates in a batch), `status` becomes optional.
  ajv's `useDefaults` fills it in from the layer schema before the annotation is stored.
- On **PUT**, `status` stays required. Otherwise a full replace without `status` would
  silently reset an accepted annotation to the default.
- **PATCH** is unchanged: the merged result is validated like a PUT.

## 3. Fetching the schema

- Request `schemaUri` with `Accept: application/schema+json` (as designed).
- **Don't follow redirects.** `…/layers/<slug>/latest` redirects to the latest version, and
  an annotation must store a numbered version. A redirect becomes `422` (problem type, e.g.
  `schema-not-versioned`).
- `404` (unknown layer, or a draft, which has no schema) → `422` (`unknown-schema`).
- Schema service down → `503`, as planned in phase 4.

## 4. What the generated schema checks, and what stays in storage

- The generated schema validates the client-supplied annotation as the API receives it
  (camelCase, D39): `kind`, `status`, `layerUri` (a `const`), selector `type`s in `targets`,
  and `body`.
- **`layerUri` is fixed** by the schema, so an annotation can't name version 3 of one layer
  while its `layerUri` names another. Storage doesn't need its own check for this.
- The generated schema doesn't constrain how many targets or refs an annotation has.
  Storage's structural checks per kind (`checkKindStructure`) keep doing that.

## 5. Later: count annotations per version

The schema builder will want to say "1,240 annotations use version 3" before a change
creates a new version. Storage has no count today (the list endpoint is cursor-paged
without a total). Not needed for the first schema-service version. Options when needed: a
count endpoint (`GET /annotations:count?schema=…`) or an optional total on the list.

## Roadmap changes

In the [roadmap](2026-10-05-annotation-storage-roadmap.md): the Validation row and
phase 4 now say ajv instead of `zod-from-json-schema`, plus points 2 and 3 above.
