# Layer Definitions and Derived Schemas

**Status:** Proposal (decision log D20; revised by D21–D24, D26, D28–D31).
**Last updated:** 2026-10-02
**Related:** [decision-log.md](decision-log.md) ·
[annotation-storage-design.md](annotation-storage-design.md)

## 1. The idea

Users design annotation layers in a schema builder. Each layer is stored as one
**high-level layer definition**, the single source of truth. It has two parts:

- **Layer properties:** how the layer behaves on the platform. Which annotation kinds it
  allows, what it can target, its status values, and so on.
- **Data schema:** the fields of the annotation body, with their type, validation,
  search, widget and semantic (IRI) options.

Everything else is **generated** from that definition. No one writes these by hand:

| Derived artifact | Used by | Purpose |
|---|---|---|
| **Annotation JSON Schema** (draft 2020-12) | storage service, editor UI, ML preprocessing | validating the **whole annotation** for this layer: kind, status, selector types, and the body (D28) |
| **JSON-LD `@context`** | W3C publisher | giving body fields a meaning (IRIs) in W3C annotations |
| **Search config** | search service | which fields are facets, which are full-text, which analyzer |
| **UI form config** | editor UI | which widget to show per field, labels, order |

Layer definitions are **versioned and immutable**. Any change creates a new version,
with a new set of derived artifacts. An annotation points at the exact version it was
made with (`schema_uri`).

## 2. What each schema can and can't do

**High-level layer definition**
- ✅ Holds *everything*: platform behaviour, fields, validation, search, widgets, IRIs.
- ✅ Understandable for users and the builder UI.
- ❌ No standard tool understands it. It only works together with the generators.

**JSON Schema**
- ✅ Validates structure and values:
  - types, with min/max, length, patterns and formats (date, uri)
  - fixed value lists (`enum`)
  - multiple values (arrays, with `minItems`, `maxItems`, `uniqueItems`)
  - required fields
  - simple conditions (`if`/`then`)
- ✅ Standard and portable. The same schema runs in storage (ajv) and in the browser.
- ❌ Can't check that a lookup value **exists** in an external service. That needs an
  asynchronous check in code.
- ❌ Can't check rules that involve other data, e.g. "must refer to an existing
  annotation".
- ❌ Has no notion of platform behaviour that isn't about one annotation's own data:
  facetable, widget, granularity, relation endpoint layers. (Allowed kinds, status
  values and selector types *are* expressible, as `const`/`enum`, which is why the
  generated schema covers the whole annotation, D28.)
- ❌ Has no **meaning**. It says `role` is a string, not what `role` stands for.

**JSON-LD `@context`**
- ✅ Maps each field to an IRI, so W3C and linked-data consumers know what it means.
- ✅ Declares datatypes (`xsd:date`, `xsd:integer`), links (`@type: @id`) and sets
  (`@container: @set`).
- ❌ Doesn't validate anything. Invalid data expands into equally invalid RDF.
- ❌ Knows nothing about required fields, value ranges, the UI or search.

**Search config and UI form config**
- ✅ Carry exactly what their service needs, nothing more.
- ❌ Platform-internal formats, with no standard behind them.

## 3. Properties of the high-level definition

### Layer properties

| Property | Example | Used for |
|---|---|---|
| `uri`, `version` | `https://id.annophis.example/layers/person-mention`, `3` | identity; `schema_uri` = uri + version (a canonical URL, D23) |
| `label`, `description` | `{en: "Person mention", nl: "Persoonsvermelding"}` | builder and editor UI |
| `kinds` | `[span]`, or `[relation]` | `kind` `const`/`enum` in the generated annotation schema |
| `selectorTypes` | `[TextPositionSelector, TextQuoteSelector]`, `[SvgSelector, FragmentSelector]` (optional) | `enum` on `targets[].selectors[].type` in the generated annotation schema; selectors are never parsed (D21). Absent = any selector |
| `relation` | `{from: <layer-uri>, to: <layer-uri>}` | for relation layers: allowed endpoint layers. Enforced by the editor in v1, not by storage (D31) |
| `chain` | `{ordered: true}` | for chain layers (editor) |
| `statusValues`, `defaultStatus` | `[suggested, accepted, rejected]`, `suggested` | a subset of the **platform-wide status codes** (D30); `status` `enum` with a `default` in the generated annotation schema |
| `granularity` | `token`, `sentence`, `character` (optional) | span boundaries; enforced by the editor and ML preprocessing, not by storage (D31) |
| `motivation` | `identifying`, `tagging`, `classifying`, `linking`, `commenting`, … | W3C `motivation` of every annotation in the layer, added by the W3C publisher (D24) |
| `bodyPurpose` | `identifying`, `classifying`, … (optional) | W3C `purpose` of the body, added by the W3C publisher (D24) |
| `densePolicy` | `read-only`, `curated` or `suggestions` | only for dense ML layers, which are optional and not in v1 (D22) |
| `bodyType` | `https://vocab.example/PersonMention` (optional) | `@type` of the body in W3C export |
| `iriBase` | `https://vocab.example/person-mention/` (optional) | base for default field IRIs |

### Field properties

| Group | Property | Example / values | Default |
|---|---|---|---|
| **Identity** | `name` | `role` (the key in the body) | required |
| | `label`, `description` | multilingual | `name` |
| **Type** | `type` | `string`, `text`, `number`, `integer`, `boolean`, `date`, `enum`, `lookup-string`, `lookup-ref` | required |
| | `values` | for `enum`: `[{value: sender, label: {en: "Sender"}}, …]` | — |
| | `multiple` | `true` / `false` | `false` |
| | `minItems`, `maxItems`, `unique` | when `multiple` | none, none, `true` |
| **Validation** | `required` | `true` / `false` | `false` |
| | `minLength`, `maxLength`, `pattern` | strings and text | — |
| | `minimum`, `maximum`, `multipleOf` | numbers | — |
| | `format` | `uri`, `email`, `date`, … | — |
| | `default` | a default value | — |
| **Semantics** | `iri` | `https://schema.org/name` (optional) | `iriBase` + `name` |
| | `datatype` | override, e.g. `xsd:gYear` | derived from `type` |
| **Lookup** | `service` | `trismegistos-people` (a registered lookup service) | — |
| | `valuePattern` | `^https://www\.trismegistos\.org/person/` | from the service |
| | `verify` | `true`: asynchronous existence check | `false` |
| **Search** | `facetable` | `true` / `false` | `false` |
| | `searchable` | full-text `true` / `false` | `true` for `text` |
| | `sortable` | `true` / `false` | `false` |
| | `language` | `grc`, `la`, `nl`, … (enables stemming where available) | none (language-neutral) |
| | `matching` | `folded` (diacritic-insensitive), `exact`, or `both` | `both` |
| **Widget** | `widget` | `input`, `textarea`, `select`, `radio`, `checkbox`, `autocomplete`, `date-picker` | derived from `type` |
| | `placeholder`, `help` | multilingual | — |
| | `order`, `group` | layout in the form | order of definition |
| | `hidden`, `readOnly` | e.g. fields set by ML | `false` |
| **Lifecycle** | `deprecated` | kept for old data, hidden in new forms | `false` |

## 4. Conversion rules

| Field `type` | JSON Schema | JSON-LD `@context` term | Search | Default widget |
|---|---|---|---|---|
| `string` | `type: string` + length/pattern/format | `{"@id": iri}` (plain literal) | keyword (facetable) or full text | `input` |
| `text` | `type: string` | `{"@id": iri}` | full text | `textarea` |
| `number` | `type: number` + min/max | `{"@id": iri, "@type": "xsd:decimal"}` | numeric | `input[number]` |
| `integer` | `type: integer` | `{"@id": iri, "@type": "xsd:integer"}` | numeric | `input[number]` |
| `boolean` | `type: boolean` | `{"@id": iri, "@type": "xsd:boolean"}` | facet | `checkbox` |
| `date` | `type: string, format: date` | `{"@id": iri, "@type": "xsd:date"}` | date | `date-picker` |
| `enum` | `enum: [...]` (or `oneOf` + `const` + `title` for labels) | `{"@id": iri}` (optionally `@type: @vocab` to map values to IRIs) | facet | `select` / `radio` |
| `lookup-string` | `type: string` (+ `pattern`) | `{"@id": iri}` (plain literal) | facet on the value | `autocomplete` |
| `lookup-ref` | object `{id, label}`; `id` is `format: uri` + `valuePattern`, `label` is a string; both required | the term maps to `{"@id": iri}`; `id` → `@id`, `label` → `rdfs:label` | facet on `label`, filter on `id` | `autocomplete` |

**Rules that apply to every type**

- `multiple: true` wraps the type in `type: array` with `items`, plus `minItems`,
  `maxItems`, `uniqueItems`. In JSON-LD it adds `"@container": "@set"`.
- `required: true` adds the field to `required` in JSON Schema. JSON-LD ignores it.
- `iri` defaults to `iriBase + name`. A user-chosen IRI from an existing vocabulary
  (schema.org, Dublin Core, CIDOC-CRM, LAWD, SNAP-DRGN) replaces it.
- `verify: true` on a lookup adds an asynchronous ajv keyword, or a checker service on
  NATS. It's never part of the plain, portable JSON Schema.
- The generated schema always sets `additionalProperties: false` on the body, so bodies can't
  carry fields the layer doesn't define.

### The two kinds of lookup

- **`lookup-string`:** the value *is* the string, e.g. a place name from a controlled
  list (`"Oxyrhynchus"`). It's simple to store, facet and search. If the service
  renames an entry, the stored value stays as it was.
- **`lookup-ref`:** the value is an identified entity with a copy of its label:

  ```json
  "identifier": [
    { "id": "https://www.trismegistos.org/person/12345", "label": "Aurelius Isidorus" }
  ]
  ```

  The `id` is the identity: it's what W3C and linked-data consumers link to, and what
  filters use. The `label` is a copy made when the value was chosen. It lets facets,
  search and display work without calling the lookup service. Refreshing labels later
  is optional (open point O11).

## 5. Example

A layer definition in YAML (JSON would work the same):

```yaml
uri: https://id.annophis.example/layers/person-mention
version: 3
label: { en: Person mention }
kinds: [span]
selectorTypes: [TextPositionSelector, TextQuoteSelector]
motivation: identifying
statusValues: [suggested, accepted, rejected, curated]
defaultStatus: suggested
granularity: token
iriBase: https://vocab.example/person-mention/
fields:
  - name: name
    type: string
    required: true
    iri: https://schema.org/name
    search: { searchable: true }
  - name: role
    type: enum
    values: [sender, recipient, mentioned]
    search: { facetable: true }
    widget: { widget: radio }
  - name: identifier
    type: lookup-ref
    multiple: true
    iri: https://schema.org/sameAs
    lookup: { service: trismegistos-people, verify: true }
    search: { facetable: true }
```

The generated **annotation JSON Schema** (D28). It validates the whole annotation for
this layer version. The body schema is nested under `$defs`:

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://id.annophis.example/layers/person-mention/3",
  "type": "object",
  "required": ["kind", "status", "targets", "body"],
  "properties": {
    "kind":   { "const": "span" },
    "status": { "enum": ["suggested", "accepted", "rejected", "curated"],
                "default": "suggested" },
    "targets": {
      "type": "array", "minItems": 1,
      "items": {
        "type": "object",
        "properties": {
          "selectors": {
            "type": "array",
            "items": {
              "type": "object", "required": ["type"],
              "properties": {
                "type": { "enum": ["TextPositionSelector", "TextQuoteSelector"] }
              }
            }
          }
        }
      }
    },
    "body": { "$ref": "#/$defs/body" }
  },
  "$defs": {
    "body": {
      "type": "object",
      "required": ["name"],
      "additionalProperties": false,
      "properties": {
        "name": { "type": "string", "minLength": 1 },
        "role": { "enum": ["sender", "recipient", "mentioned"] },
        "identifier": {
          "type": "array", "uniqueItems": true,
          "items": {
            "type": "object", "required": ["id", "label"], "additionalProperties": false,
            "properties": {
              "id":    { "type": "string", "format": "uri",
                         "pattern": "^https://www\\.trismegistos\\.org/person/" },
              "label": { "type": "string" }
            }
          }
        }
      }
    }
  }
}
```

Notes on the annotation schema:

- It only constrains the parts that depend on the layer: `kind`, `status`, selector
  `type`s and `body`. Fields that storage owns (`id`, `revision`, timestamps) or that
  are generic (`project_uri`, `creator_id`, refs) aren't described by it, so the top
  level doesn't set `additionalProperties: false`. The body does.
- Selectors are only checked on their `type`. Their other properties pass through
  unchanged (D21).
- Storage runs ajv with `useDefaults`, so a missing `status` gets the layer's
  `defaultStatus`.

The generated **JSON-LD context**:

```json
{
  "@context": {
    "xsd":        "http://www.w3.org/2001/XMLSchema#",
    "rdfs":       "http://www.w3.org/2000/01/rdf-schema#",
    "name":       "https://schema.org/name",
    "role":       "https://vocab.example/person-mention/role",
    "identifier": { "@id": "https://schema.org/sameAs", "@container": "@set" },
    "id":         "@id",
    "label":      "rdfs:label"
  }
}
```

## 6. How the schemas fit in the application

```mermaid
flowchart LR
    builder["Schema builder UI"] -->|create / new version| schemaSvc

    subgraph schemaSvc["Schema service"]
        def[("Layer definitions<br/>(immutable versions)")]
        gen["Generators"]
        def --> gen
    end

    gen --> js["Annotation JSON Schema"]
    gen --> ctx["JSON-LD @context"]
    gen --> sc["Search config"]
    gen --> ui["UI form config"]

    lookup["Lookup services<br/>(Trismegistos, Wikidata, …)"]

    editor["Annotation editor UI"]
    storage["Storage service"]
    search["Search service"]
    w3c["W3C publisher"]

    ui --> editor
    js --> editor
    js --> storage
    sc --> search
    ctx --> w3c
    def -. layer definition .-> editor
    def -. layer definition .-> w3c

    editor -->|autocomplete| lookup
    storage -. verify: true .-> lookup

    editor -->|write annotation| storage
    storage -->|events via NATS| search
    storage -->|events via NATS| w3c
```

- The **editor** builds its forms from the UI config, validates with the annotation
  schema for instant feedback, and enforces the rules a schema can't express:
  granularity and relation endpoint layers (D31).
- **ML preprocessing** (LIF to storage annotations) aligns spans to the layer's
  granularity and can validate against the same annotation schema before sending.
- **Storage** validates every write with the same annotation schema (the authoritative,
  synchronous check). It never reads the layer definition itself (D28).
- The **search service** indexes the fields named in the search config.
- The **W3C publisher** attaches the JSON-LD context when converting annotations.

### Requesting a layer version (D23)

Every layer version has one canonical URL. Services ask it for the representation they
need, by content negotiation or with an explicit format path:

| Request | Returns | Used by |
|---|---|---|
| `GET …/layers/person-mention/3` with `Accept: application/json`, or `…/3/json` | the layer definition | builder UI, editor, ML preprocessing |
| `Accept: application/schema+json` | the generated annotation JSON Schema | storage, editor UI, ML preprocessing |
| `Accept: application/ld+json`, or `…/3/json_ld` | the generated JSON-LD context plus the W3C layer properties (`motivation`, `bodyPurpose`, `bodyType`) | W3C publisher |

The exact name of an explicit path for the JSON Schema is still to be chosen.

### From one stored body to W3C bodies (D26)

Annotations store exactly one body. The W3C publisher may split it into several W3C
bodies, following the layer definition. For example:

- a `lookup-ref` field becomes a `SpecificResource` body pointing at the entity, with
  `purpose: identifying`
- a free-text comment field becomes a separate `TextualBody` with
  `purpose: commenting` and `format: text/plain`, so generic W3C clients (Mirador,
  Annotorious, Recogito) display it
- the remaining fields stay together in one structured body, typed with `bodyType` and
  described by the JSON-LD context

A field could declare its mapping like this (the exact property is still to be designed,
together with the W3C publisher spec):

```yaml
- name: comment
  type: text
  w3c: { body: textual, purpose: commenting }
```

In the W3C model every body relates to the **target**, not to the other bodies. A comment
written together with the annotation reads as a note on the annotation as a whole, which
fits a second body. A comment made later by someone else, *about* the annotation (a
reviewer's remark, a discussion), is a separate annotation whose target is the first
annotation (`motivation: commenting` or `replying`). Review discussions are usually
internal workflow and not published.

## 7. LinkML: worth investigating, but not our first choice

[LinkML](https://linkml.io) (Linked Data Modeling Language) implements the same idea:
one YAML model, with generators for JSON Schema, a JSON-LD context, SHACL, TypeScript
types and more.

- **Worth studying** for its proven mapping conventions (slots, ranges, multivalued,
  IRIs, prefixes), and possibly for reuse later.
- **Why not now:**
  - the toolchain is Python, while our services are NestJS
  - it's aimed at data-modelling experts, not end users in a schema builder
  - it has no place for platform concepts (widgets, facets, status values,
    granularity), which we'd have to add as annotations anyway
  - our schemas are flat, which it more than covers
- **Recommendation:** a **small custom layer definition** with generators of a few
  hundred lines, borrowing LinkML's conventions. Reconsider if schemas become richer
  (nested classes, inheritance, SHACL validation).

## 8. Open questions

- The format of the layer definition itself: YAML or JSON, and a JSON Schema for the
  definition, so the builder and the schema service can validate it.
- Label refresh policy for `lookup-ref` values (O11).
- Layer properties live in the layer definition (O3 for storage is settled by D28: storage
  only uses the generated annotation schema). The editor, ML preprocessing and W3C
  publisher read the definition itself.
- How a field declares its W3C body mapping (D26).
- How lookup services are registered: endpoint, search API, value pattern.
