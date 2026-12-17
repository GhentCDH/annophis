# Layer Definitions and Derived Schemas

**Status:** Proposal (decision log D20; revised by D21–D24, D26, D28–D31, D45–D51).
**Last updated:** 2026-12-16
**Related:** [decision-log.md](../ms-annotation-storage/decision-log.md) ·
[annotation-storage-design.md](../ms-annotation-storage/annotation-storage-design.md) ·
[thesaurus-service.md](../ideas/thesaurus-service.md) ·
Discussion: [GhentCDH/annophis#32](https://github.com/GhentCDH/annophis/issues/32)

## 1. The idea

Users design annotation layers in a schema builder. Each layer is stored in the **schema
service** as one **layer definition**, the single source of truth. A layer definition has
four parts:

| Part | What it holds | Versioned |
|---|---|---|
| **Metadata** | identity, name, description, state | no |
| **Rules** | how the layer's annotations must look and what they mean: allowed kinds, selector types, status values, granularity, relation endpoints, W3C motivation and body type | yes |
| **Fields** | the data schema of the annotation body: fields with their type, validation and meaning (IRI) | yes |
| **Presentation** | how the editor shows the layer: labels, widgets, order, help texts | no |

A fifth part, **workflow** (how people work with the layer, e.g. `densePolicy`), is not
versioned either. It is empty in v1.

**One rule decides what is versioned (D45):** a change creates a new version when it
changes which annotations are valid, or what they mean. Rules and fields are versioned.
Metadata, presentation and workflow are edited in place. Each version is immutable, and
an annotation points at the exact version it was made with (`schema_uri`).

From the versioned part, the schema service **generates**:

| Generated artifact | Used by | Purpose |
|---|---|---|
| **Annotation JSON Schema** (draft 2020-12) | storage, editor, ML preprocessing | validating the **whole annotation** for this layer version: kind, status, selector types and body (D28) |
| **JSON-LD `@context`** | W3C publisher | giving body fields a meaning (IRIs) in published W3C annotations (D49) |

Nobody writes these by hand. Other services (the editor, the W3C publisher, later a
search service) read the layer definition itself.

**Search is left out for now** (O17). Whether search settings belong in the layer
definition, or in a search service that reads layer definitions, is decided later.

## 2. What each format can and can't do

**Layer definition**
- ✅ Holds everything: rules, fields, validation, meaning, presentation.
- ✅ Understandable for users and the builder UI.
- ❌ No standard tool understands it. It only works together with the generators.

**JSON Schema**
- ✅ Validates structure and values:
  - types, with min/max, length, patterns and formats (uri)
  - fixed value lists (`enum`)
  - multiple values (arrays, with `minItems`, `maxItems`, `uniqueItems`)
  - required fields
  - simple conditions (`if`/`then`)
- ✅ Standard and portable. The same schema runs in storage (ajv) and in the browser.
- ✅ Covers the rules that concern one annotation's own data: allowed kinds, status values
  and selector types, as `const`/`enum` (D28).
- ❌ Can't check rules that involve other data: a relation's endpoint layers, or a span's
  granularity against the text. The editor enforces those (D31).
- ❌ Has no **meaning**. It says `role` is a string, not what `role` stands for.

Validation **never checks whether a lookup value exists** (D47). It only checks the
shape of the value: for a `lookup-ref`, a URI and a label. A value whose URI is down or
unknown is still valid.

**JSON-LD `@context`**
- ✅ Maps each field to an IRI, so W3C and linked-data consumers know what it means.
- ✅ Declares datatypes (`xsd:integer`), links (`@id`) and sets (`@container: @set`).
- ❌ Doesn't validate anything. Invalid data expands into equally invalid RDF.
- ❌ Knows nothing about required fields, value ranges or the UI.

## 3. The parts of a layer definition

### Metadata (not versioned)

| Property | Example | Used for |
|---|---|---|
| `uri` | `https://id.annophis.example/layers/person-mention` | identity of the layer; the slug (`person-mention`) is unique on the platform |
| `label`, `description` | `{en: "Person mention", nl: "Persoonsvermelding"}` | builder and editor |
| `state` | `active` or `retired` | a retired layer is no longer offered for new annotations |

### Rules (versioned)

| Property | Example | Used for |
|---|---|---|
| `kinds` | `[span]`, or `[relation]` | `kind` `const`/`enum` in the annotation schema |
| `selectorTypes` | `[TextPositionSelector, TextQuoteSelector]` (optional) | `enum` on `targets[].selectors[].type` in the annotation schema; selectors are never parsed (D21). Absent = any selector |
| `statusValues`, `defaultStatus` | `[suggested, accepted, rejected]`, `suggested` | a subset of the **platform-wide status codes** (D30); `status` `enum` with a `default` in the annotation schema |
| `granularity` | `token`, `sentence`, `character` (optional) | span boundaries; enforced by the editor and ML preprocessing, not by storage (D31) |
| `relation` | `{from: <layer-uri>, to: <layer-uri>}` | relation layers: allowed endpoint layers; enforced by the editor in v1 (D31) |
| `chain` | `{ordered: true}` | chain layers (editor) |
| `motivation` | `identifying`, `tagging`, `classifying`, `linking`, `commenting`, … | W3C `motivation` of every annotation in the layer, added by the W3C publisher (D24) |
| `bodyPurpose` | `identifying`, `classifying`, … (optional) | W3C `purpose` of the body, added by the W3C publisher (D24) |
| `bodyType` | `https://vocab.example/PersonMention` (optional) | type of the body in W3C export; the JSON-LD context is scoped to it (D49). Default: `iriBase` + the layer slug in PascalCase |
| `iriBase` | `https://vocab.example/person-mention/` (optional) | base for default field IRIs. Default: `<layer uri>#` |

### Fields (versioned)

| Group | Property | Example / values | Default |
|---|---|---|---|
| **Identity** | `name` | `role` (the key in the body). Letters, digits and `_`, starting with a letter. `id`, `type` and `purpose` are reserved (D49) | required |
| **Type** | `type` | `string`, `text`, `number`, `integer`, `boolean`, `date`, `enum`, `lookup-string`, `lookup-ref` | required |
| | `values` | for `enum`: `[{value: sender, iri: …}, …]`; `iri` is optional | — |
| | `multiple` | `true` / `false` | `false` |
| | `minItems`, `maxItems`, `unique` | when `multiple` | none, none, `true` |
| | `edtfLevel` | for `date`: `0` or `1` (§4) | `1` |
| **Validation** | `required` | `true` / `false` | `false` |
| | `minLength`, `maxLength`, `pattern` | strings and text | — |
| | `minimum`, `maximum`, `multipleOf` | numbers | — |
| | `format` | `uri`, `email`, … | — |
| | `default` | a default value, filled in by ajv `useDefaults` | — |
| **Semantics** | `iri` | `https://schema.org/name` (optional) | `iriBase` + `name` |
| | `datatype` | override, e.g. `xsd:anyURI` | derived from `type` |
| **Lookup** | `lookup.service` | `trismegistos-people` (a registered lookup service) | — |
| | `lookup.scheme` | a thesaurus scheme URI, when the service is the thesaurus (under consideration) | — |
| | `lookup.valuePattern` | `^https://www\.trismegistos\.org/person/` | from the service registration |

### Presentation (not versioned)

Presentation is keyed by field name, so one presentation serves every version of the
layer. If a field's type changes between versions and its widget no longer fits, the
editor falls back to the default widget for the type.

| Property | Example / values | Default |
|---|---|---|
| `label`, `description` | multilingual | the field `name` |
| `widget` | `input`, `textarea`, `select`, `radio`, `checkbox`, `autocomplete`, `date-picker`, `edtf-input` | derived from `type` |
| `values` | labels of `enum` values: `{sender: {en: "Sender"}}` | the value itself |
| `placeholder`, `help` | multilingual | — |
| `order`, `group` | layout in the form | order of definition |
| `hidden`, `readOnly` | e.g. fields set by ML | `false` |
| `deprecated` | kept for old data, hidden in new forms | `false` |

## 4. Conversion rules

| Field `type` | JSON Schema | JSON-LD term (inside the body type's context) | Default widget |
|---|---|---|---|
| `string` | `type: string` + length/pattern/format | `{"@id": iri}` (plain literal) | `input` |
| `text` | `type: string` | `{"@id": iri}` | `textarea` |
| `number` | `type: number` + min/max | `{"@id": iri, "@type": "xsd:decimal"}` | `input[number]` |
| `integer` | `type: integer` | `{"@id": iri, "@type": "xsd:integer"}` | `input[number]` |
| `boolean` | `type: boolean` | `{"@id": iri, "@type": "xsd:boolean"}` | `checkbox` |
| `date` | `type: string` + a generated `pattern` for the EDTF level | `{"@id": iri, "@type": <EDTF datatype>}` | `edtf-input` |
| `enum` | `enum: [...]` | `{"@id": iri}`; if values have an `iri`: `"@type": "@vocab"` with a scoped context mapping each value to its IRI | `select` / `radio` |
| `lookup-string` | `type: string` (+ `valuePattern`) | `{"@id": iri}` (plain literal) | `autocomplete` |
| `lookup-ref` | object `{id, label}`; `id` is `format: uri` (+ `valuePattern`), `label` a non-empty string; both required | `{"@id": iri}` with a scoped context: `id` → `@id`, `label` → `rdfs:label` | `autocomplete` |

**Rules that apply to every type**

- `multiple: true` wraps the type in `type: array` with `items`, plus `minItems`,
  `maxItems`, `uniqueItems`. In JSON-LD it adds `"@container": "@set"`.
- `required: true` adds the field to `required` in JSON Schema. On a `string` or `text`
  field it also adds `minLength: 1`; on a `multiple` field, `minItems: 1`. JSON-LD
  ignores it.
- `iri` defaults to `iriBase + name`. A user-chosen IRI from an existing vocabulary
  (schema.org, Dublin Core, CIDOC-CRM, LAWD, SNAP-DRGN) replaces it.
- The generated schema always sets `additionalProperties: false` on the body, so bodies
  can't carry fields the layer doesn't define.
- **The generated schema contains no labels or descriptions** (no `title`, no
  `description`). Presentation changes then never change it.
- The generated schema only uses standard keywords and the standard `uri` format
  (ajv-formats). No custom keywords, so it runs unchanged in every ajv consumer.

### Dates: EDTF (D48)

A `date` field holds an [EDTF](https://www.loc.gov/standards/datetime/) string (ISO
8601-2), which covers what historical data needs and plain ISO dates can't express:

| `edtfLevel` | Accepts | Examples |
|---|---|---|
| `0` | year, month or day, and intervals | `0250`, `0250-03`, `0250-03-14`, `0250/0260` |
| `1` | level 0, plus negative years, uncertain and approximate dates, unspecified digits, open interval ends, seasons | `-0031`, `0250?`, `0250~`, `025X`, `0250/..` |

The schema accepts any valid EDTF string of the chosen level, checked with a generated
regex `pattern`. The widget controls how users enter a date. Level 2 (sets, lists,
qualifications per component) is not supported, because a regex can't reasonably check
it.

### The two kinds of lookup

- **`lookup-string`:** the value *is* the string, e.g. a place name from a controlled
  list (`"Oxyrhynchus"`). It's simple to store and search. If the service renames an
  entry, the stored value stays as it was.
- **`lookup-ref`:** the value is an identified entity with a copy of its label:

  ```json
  "identifier": [
    { "id": "https://www.trismegistos.org/person/12345", "label": "Aurelius Isidorus" }
  ]
  ```

  The `id` is the identity: it's what W3C and linked-data consumers link to. The `label`
  is a copy made when the value was chosen, so display works without calling the lookup
  service. Refreshing labels later is optional (O11).

Validation checks only the shape (D47): `id` is a URI matching `valuePattern`, `label` is
a non-empty string. Whether the entity exists is never checked, so storage never depends
on an external service being up. The editor's autocomplete only offers existing values.

**Under consideration: a thesaurus service.** Reusable, open or hierarchical lists would
live in a separate thesaurus service (SKOS), and fields would use them as a `lookup-ref`
with `lookup.scheme`. Small, fixed lists stay an `enum`. See
[thesaurus-service.md](../ideas/thesaurus-service.md).

### JSON-LD: the context is scoped to the body type (D49)

A JSON-LD context applies to the whole document. If a layer context defined a field
`source`, it would also redefine `target.source` and break the annotation itself. If it
didn't define it, the body field would silently take the W3C meaning of `source`. The same
holds for `format`, `value`, `language` and other W3C terms.

So the generated context only defines the **body type**, with the field terms in a
**type-scoped context** (JSON-LD 1.1). Field terms then only apply inside a body of that
type:

- Every layer has a body type: `bodyType`, or a default generated from the layer slug.
  The type's term is the layer slug in PascalCase, unique because slugs are unique.
- Field names `id` and `type` (JSON-LD identity and type) and `purpose` (added to the
  body by the W3C publisher) are reserved. The builder refuses them.
- `lookup-ref` and `enum` fields get a property-scoped context for their values.
- Consumers need a JSON-LD 1.1 processor. jsonld.js, which the W3C publisher uses (D11),
  supports it.

## 5. Versions (D45)

### What creates a new version

| Change | New version? |
|---|---|
| add, remove or rename a field | yes |
| make a field required, or optional | yes |
| change a type, a limit, a pattern, `multiple` | yes |
| add or remove an `enum` value | yes |
| change a field IRI, `iriBase`, `bodyType`, `motivation` | yes |
| change `kinds`, `selectorTypes`, status values, `granularity`, relation endpoints | yes |
| change a label, help text, widget, order or `enum` value label | no |
| mark a field `deprecated` or `hidden` | no |
| change metadata (label, description, state) | no |

Every change to the data creates a new version, also when old annotations stay valid
(e.g. a required field becomes optional). One plain rule is clearer for users than
distinguishing compatible and breaking changes.

### Draft and published

- Changes to rules or fields go into a **draft**. A layer has at most one draft. A draft
  has no version number and can be edited freely.
- **Publishing** gives the draft the next version number (1, 2, 3, …) and makes it
  immutable. Only published versions have an annotation schema and a JSON-LD context
  that other services can request, so no annotation can point at a draft.
- Before saving a change, the builder says whether it goes into a draft and how many
  annotations use the current version ("this change creates version 4; 1,240
  annotations use version 3").

### Annotations on older versions

- Storage accepts writes for any published version. An ML job, for example, can stay on
  the version it was built for.
- There is **no automatic migration**: the platform can't fill in a new required field.
  The editor tells the user that an annotation uses an older version and offers a manual
  update to the latest version. The details of that flow are for the editor spec.

## 6. URIs and formats (D46)

| URI | Returns | Changes? |
|---|---|---|
| `…/layers/person-mention` | the layer: metadata, presentation, workflow, the list of published versions (number, publication date) and the latest version | yes; cache with an ETag |
| `…/layers/person-mention/latest` | `303` redirect to the latest published version | yes |
| `…/layers/person-mention/draft` | the draft, for the builder | yes |
| `…/layers/person-mention/3` | version 3. Plain `GET` returns the definition; other formats by content negotiation | never |
| `…/layers/person-mention/3/definition` | the versioned part: rules and fields | never |
| `…/layers/person-mention/3/schema` | the generated annotation JSON Schema; its `$id` is this URL | never |
| `…/layers/person-mention/3/context` | the generated JSON-LD context | never |

- **`schema_uri` is the version URL** (`…/person-mention/3`). It names version 3 of the
  layer; the JSON Schema is one of its representations. `layer_uri` is the layer URL.
- **Annotations always store a numbered version**, never `latest`. Storage doesn't
  follow redirects when it fetches a schema, so a `latest` URI fails validation. New
  annotations get the version `latest` points to; the editor and jobs resolve it first.
- **Format paths are the reliable form.** Every link uses them: `$id`, the `@context` in
  published annotations, documentation. Generic tools then get the right document,
  whatever `Accept` header they send.
- **Content negotiation on the version URL is a convenience** (D23): `Accept:
  application/json` returns the definition, `application/schema+json` the schema,
  `application/ld+json` the context. The response is the same as the matching path, with
  `Vary: Accept` and a `Content-Location` header that names the path. Storage requests
  `schema_uri` with `Accept: application/schema+json`, as it does now.
- **The context URL is public:** no login, CORS enabled, served as
  `application/ld+json`, never removed. Published W3C annotations refer to it:

  ```json
  "@context": [
    "http://www.w3.org/ns/anno.jsonld",
    "https://id.annophis.example/layers/person-mention/3/context"
  ]
  ```

  The other URIs follow access control (D23).
- The context holds only the context. The W3C publisher reads `motivation`,
  `bodyPurpose` and `bodyType` from `/definition`.

## 7. Example

A layer definition in YAML (JSON works the same):

```yaml
# metadata (not versioned)
uri: https://id.annophis.example/layers/person-mention
label: { en: Person mention, nl: Persoonsvermelding }
state: active

# versioned part
version: 3
rules:
  kinds: [span]
  selectorTypes: [TextPositionSelector, TextQuoteSelector]
  statusValues: [suggested, accepted, rejected, curated]
  defaultStatus: suggested
  granularity: token
  motivation: identifying
  bodyType: https://vocab.example/PersonMention
  iriBase: https://vocab.example/person-mention/
fields:
  - name: name
    type: string
    required: true
    iri: https://schema.org/name
  - name: role
    type: enum
    values: [{ value: sender }, { value: recipient }, { value: mentioned }]
  - name: identifier
    type: lookup-ref
    multiple: true
    iri: https://schema.org/sameAs
    lookup: { service: trismegistos-people, valuePattern: '^https://www\.trismegistos\.org/person/' }

# presentation (not versioned), keyed by field name
presentation:
  name: { label: { en: Name } }
  role:
    label: { en: Role }
    widget: radio
    values: { sender: { en: Sender }, recipient: { en: Recipient }, mentioned: { en: Mentioned } }
  identifier: { label: { en: Trismegistos person } }
```

The generated **annotation JSON Schema** (`…/person-mention/3/schema`). It validates the
whole annotation for this version; the body schema is nested under `$defs`:

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://id.annophis.example/layers/person-mention/3/schema",
  "type": "object",
  "required": ["kind", "layerUri", "body"],
  "properties": {
    "kind":     { "const": "span" },
    "layerUri": { "const": "https://id.annophis.example/layers/person-mention" },
    "status":   { "enum": ["suggested", "accepted", "rejected", "curated"],
                  "default": "suggested" },
    "targets": {
      "type": "array",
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
              "label": { "type": "string", "minLength": 1 }
            }
          }
        }
      }
    }
  }
}
```

Notes on the annotation schema:

- It validates the annotation as the storage API receives it (camelCase, D39).
- It only constrains the parts that depend on the layer: `kind`, `status`, `layerUri`,
  selector `type`s and `body`. Fields that storage owns (`id`, `revision`, timestamps)
  or that are generic (`projectUri`, `generator`, `refs`) aren't described by it, so the
  top level doesn't set `additionalProperties: false`. The body does.
- **`layerUri` is a `const`,** so an annotation can't name version 3 of one layer while
  its `layerUri` names another. Published schemas never change, so this has to be in
  from the first version. *(Builder-check call.)*
- How many targets or refs an annotation has depends on its kind, and storage's own
  structural checks handle that (D28). The schema doesn't require `targets`, so the same
  generator works for relation and chain layers.
- Selectors are only checked on their `type`. Their other properties pass through
  unchanged (D21).
- Storage runs ajv with `useDefaults`, so a missing `status` gets the layer's
  `defaultStatus` (on create; see
  [phase 4 notes](../ms-annotation-storage/plans/phase-4-notes.md)).

The generated **JSON-LD context** (`…/person-mention/3/context`):

```json
{
  "@context": {
    "@version": 1.1,
    "PersonMention": {
      "@id": "https://vocab.example/PersonMention",
      "@context": {
        "name": "https://schema.org/name",
        "role": { "@id": "https://vocab.example/person-mention/role" },
        "identifier": {
          "@id": "https://schema.org/sameAs",
          "@container": "@set",
          "@context": {
            "id": "@id",
            "label": "http://www.w3.org/2000/01/rdf-schema#label"
          }
        }
      }
    }
  }
}
```

A body in a published annotation then reads `{"type": "PersonMention", "name": …, …}`.

## 8. How the schemas fit in the application

```mermaid
flowchart LR
    builder["Schema builder UI"] -->|edit draft / publish| schemaSvc

    subgraph schemaSvc["Schema service"]
        def[("Layer definitions<br/>(published versions are immutable)")]
        gen["Generators"]
        def --> gen
    end

    gen --> js["Annotation JSON Schema"]
    gen --> ctx["JSON-LD @context"]

    lookup["Lookup services<br/>(Trismegistos, Wikidata, …)"]

    editor["Annotation editor UI"]
    storage["Storage service"]
    w3c["W3C publisher"]

    js --> editor
    js --> storage
    ctx --> w3c
    def -. definition + presentation .-> editor
    def -. definition .-> w3c

    editor -->|autocomplete| lookup

    editor -->|write annotation| storage
    storage -->|events via NATS| w3c
```

- The **editor** builds its forms from the fields and the presentation, validates with
  the annotation schema for instant feedback, and enforces the rules a schema can't
  express: granularity and relation endpoint layers (D31).
- **ML preprocessing** (LIF to storage annotations) aligns spans to the layer's
  granularity and can validate against the same annotation schema before sending.
- **Storage** validates every write with the same annotation schema (the authoritative,
  synchronous check). It never reads the layer definition itself (D28).
- The **W3C publisher** reads the definition and refers to the JSON-LD context when
  converting annotations.

### From one stored body to W3C bodies (D26)

Annotations store exactly one body. The W3C publisher may split it into several W3C
bodies, following the layer definition. For example:

- a `lookup-ref` field becomes a `SpecificResource` body pointing at the entity, with
  `purpose: identifying`
- a free-text comment field becomes a separate `TextualBody` with
  `purpose: commenting` and `format: text/plain`, so generic W3C clients (Mirador,
  Annotorious, Recogito) display it
- the remaining fields stay together in one structured body, typed with the body type
  and described by the JSON-LD context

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

## 9. LinkML: worth investigating, but not our first choice

[LinkML](https://linkml.io) (Linked Data Modeling Language) implements the same idea:
one YAML model, with generators for JSON Schema, a JSON-LD context, SHACL, TypeScript
types and more.

- **Worth studying** for its proven mapping conventions (slots, ranges, multivalued,
  IRIs, prefixes), and possibly for reuse later.
- **Why not now:**
  - the toolchain is Python, while our services are NestJS
  - it's aimed at data-modelling experts, not end users in a schema builder
  - it has no place for platform concepts (widgets, status values, granularity), which
    we'd have to add as annotations anyway
  - our schemas are flat, which it more than covers
- **Recommendation:** a **small custom layer definition** with generators of a few
  hundred lines, borrowing LinkML's conventions. Reconsider if schemas become richer
  (nested classes, inheritance, SHACL validation).

The definition format itself can follow the pattern of
[crouton](https://github.com/GhentCDH/crouton): typed definitions with one schema per
field type (a discriminated union on `type`), and a published JSON Schema generated from
them for the builder and for editors. Crouton itself targets CRUD on relational data
(e.g. it has no multi-valued fields), so only the pattern is reused.

## 10. First implementation

- **The schema service is a plain NestJS app** in the annophis monorepo, like storage. It
  doesn't use crouton (D51).
- **Scope:** creating layers, editing drafts, publishing versions, and generating the
  annotation schema and the JSON-LD context, with the URIs of §6. Search is left out
  (O17).
- **Storage validates with ajv** (D50). What storage still needs (status default on
  create, schema fetch without redirects) is in
  [phase 4 notes](../ms-annotation-storage/plans/phase-4-notes.md).
- **URIs:** the service has a configurable base URL and serves the routes of §6. Making
  the identifier domain reachable, and the `/context` route public without login, is a
  deployment task (gateway, Caddy, Nomad), outside the service. *(Builder-check call.)*
- **Not in the first version:** the annotation count per version in the builder
  ("1,240 annotations use version 3"). Storage has no count yet; the builder only says
  that a change creates a new version. *(Builder-check call.)*

## 11. Open questions

- **Search:** whether search settings belong in the layer definition or in a search
  service that reads layer definitions (O17). Not in the first implementation.
- **Layer ownership:** whether a layer belongs to one project or is shared; who may
  create layers, edit drafts and publish; how a project enables a layer. Ties to access
  control (O1).
- **The EDTF datatype IRI** for the JSON-LD context. The Library of Congress publishes
  datatypes for EDTF; the exact IRI is still to be confirmed.
- **Default IRIs:** whether IRIs under the default `iriBase` (`<layer uri>#role`) should
  resolve to a description of the term.
- **Lookup services:** how they are registered (endpoint, search API, value pattern);
  label refresh for `lookup-ref` values (O11).
- **A thesaurus service** for reusable and open lists, under consideration
  ([thesaurus-service.md](../ideas/thesaurus-service.md)).
- **W3C body mapping:** how a field declares it (D26). Also: a published page that mixes
  annotations of several versions of one layer can't share one context list, because
  each version defines the same body type term. For the W3C publisher spec.
- **Updating old annotations:** how the editor offers the update to the latest version.
  For the editor spec.
