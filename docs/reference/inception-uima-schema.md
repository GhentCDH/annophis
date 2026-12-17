# INCEpTION / Apache UIMA Schema — Reference

**Status:** Reference notes. Input for the schema service design.
**Last updated:** 2026-09-29
**Related:** [decision-log.md](../ms-annotation-storage/decision-log.md) ·
[annotation-storage-design.md](../ms-annotation-storage/annotation-storage-design.md)

This note describes how INCEpTION defines annotation data. It covers:

- the Apache UIMA type system it is built on
- what validation exists
- how lookup and knowledge-base values are stored

## 1. Two levels of schema

INCEpTION has two schema levels. It's easy to mix them up.

| Level | Where it lives | What it describes |
|---|---|---|
| **UIMA Type System Descriptor** | XML, embedded in CAS / XMI exports (`TypeSystem.xml`) | Storage structure only: types, inheritance and typed features |
| **INCEpTION layer / feature model** | INCEpTION's database; the project export writes it as JSON | Everything the UI and validation need: layer behaviour, tagsets, required flags, editor traits, lookup and KB settings |

INCEpTION **generates** the UIMA type system from its layer model. A custom layer
becomes a UIMA type such as `webanno.custom.MyLayer`, and its features become
`featureDescription`s. Everything beyond "type + range" stays at the INCEpTION level
and does not appear in the UIMA XML.

## 2. UIMA Type System Descriptor — supported elements

### Elements

| Element | Parent | Meaning |
|---|---|---|
| `typeSystemDescription` | — | Root element |
| `name` | root | Name of the type system |
| `description` | root | Free text |
| `version` | root | Version string |
| `vendor` | root | Vendor / owner |
| `imports` | root | Container for imports |
| `import` | `imports` | Includes another type system, by `location="<url/path>"` or `name="<classpath name>"` |
| `types` | root | Container for type definitions |
| `typeDescription` | `types` | One type |
| `name` | `typeDescription` | Fully qualified type name, e.g. `webanno.custom.Entity` |
| `description` | `typeDescription` | Free text |
| `supertypeName` | `typeDescription` | Parent type (single inheritance), e.g. `uima.tcas.Annotation` |
| `allowedValues` | `typeDescription` | Enumeration. **Only valid when the supertype is `uima.cas.String`** |
| `value` | `allowedValues` | One allowed value |
| `string` | `value` | The value itself |
| `description` | `value` | Description of the value |
| `features` | `typeDescription` | Container for features |
| `featureDescription` | `features` | One feature |
| `name` | `featureDescription` | Feature name (unique within the type, including inherited features) |
| `description` | `featureDescription` | Free text |
| `rangeTypeName` | `featureDescription` | Value type: a primitive, an array/list, or any other type (a reference) |
| `elementType` | `featureDescription` | Optional. Element type when the range is `uima.cas.FSArray` or `uima.cas.FSList` |
| `multipleReferencesAllowed` | `featureDescription` | Optional, arrays and lists only. `false` (default) means the feature owns the array and XMI writes it inline as a multi-valued property. `true` means the array can be shared, and XMI writes it as a separate object |

### Built-in types

| Group | Types |
|---|---|
| Root | `uima.cas.TOP` |
| Primitives | `uima.cas.Boolean`, `Byte`, `Short`, `Integer`, `Long`, `Float`, `Double`, `String` |
| Arrays | `uima.cas.BooleanArray`, `ByteArray`, `ShortArray`, `IntegerArray`, `LongArray`, `FloatArray`, `DoubleArray`, `StringArray`, `FSArray` |
| Lists | `uima.cas.FSList`, `IntegerList`, `FloatList`, `StringList` |
| Text annotations | `uima.tcas.Annotation` (features `begin`, `end`; `sofa` is inherited from `uima.cas.AnnotationBase`), `uima.tcas.DocumentAnnotation` (`language`) |

### Naming rules

- A name is a dot-separated list of parts. Each part is a letter followed by letters,
  digits or `_`.
- The `uima` namespace is reserved.
- Primitives can't be subtyped, except `uima.cas.String`, which can be subtyped to
  get an enumeration.

### Example

```xml
<typeSystemDescription xmlns="http://uima.apache.org/resourceSpecifier">
  <name>Example</name>
  <types>
    <typeDescription>
      <name>example.EntityClass</name>
      <supertypeName>uima.cas.String</supertypeName>
      <allowedValues>
        <value><string>PER</string><description>Person</description></value>
        <value><string>LOC</string><description>Location</description></value>
      </allowedValues>
    </typeDescription>
    <typeDescription>
      <name>webanno.custom.Entity</name>
      <supertypeName>uima.tcas.Annotation</supertypeName>
      <features>
        <featureDescription>
          <name>value</name>
          <rangeTypeName>example.EntityClass</rangeTypeName>
        </featureDescription>
        <featureDescription>
          <name>identifier</name>
          <rangeTypeName>uima.cas.String</rangeTypeName>
        </featureDescription>
      </features>
    </typeDescription>
  </types>
</typeSystemDescription>
```

## 3. Does the schema support data validation?

**In UIMA itself, only a little.** The type system enforces:

- **Typed ranges.** A feature only accepts values of its `rangeTypeName` (or a subtype).
- **Enumerations**, through `allowedValues` on a String subtype. The CAS rejects any other
  value when it is set. This is the only kind of value constraint.
- **Structure.** Single inheritance and unique feature names. Types from different
  descriptors are merged, and a merge fails on conflicting ranges.

UIMA has **no** required fields, min/max, patterns, lengths or cardinality rules.

**INCEpTION adds its own validation** on top, in its layer/feature model. These settings
are not in the UIMA XML.

### Layer settings (`AnnotationLayer`)

| Setting | Values | Effect |
|---|---|---|
| `type` | span, relation, chain, document metadata | Kind of layer |
| `anchoringMode` | `characters`, `singleToken`, `tokens`, `sentences` | Allowed span boundaries. Zero-width spans are only allowed in `characters` mode |
| `overlapMode` | `none`, `stackingOnly`, `overlapOnly`, `any` | Whether annotations may overlap or sit on exactly the same span ("stacking") |
| `crossSentence` | boolean | Whether an annotation may cross a sentence boundary |
| `validationMode` | `never`, `always` | Whether the layer is checked when a document is marked finished |
| `readonly` | boolean | Annotations can't be edited |
| `attachType` / `attachFeature` | layer / feature | For relations: which span layer they connect, and optionally which feature on that layer they attach through |
| `linkedListBehavior` | boolean | Chains only: behaves as a linked list |
| `showTextInHover`, `traits` | — | Display options and extra JSON settings |

### Feature settings (`AnnotationFeature`)

| Setting | Effect |
|---|---|
| `type` | `uima.cas.String`, `Integer`, `Float`, `Boolean`, `kb:…` (concept), `lookup:string`, or a layer type (link/slot) |
| `required` | Value must be set. **The main validation flag** |
| `tagset` | Tagset whose tags are the allowed values. Closed unless the tagset allows new tags (see below) |
| `multiValueMode` | `none` or `array` (multi-valued, stored as a UIMA array) |
| `linkMode` + `linkTypeName`, `linkTypeRoleFeatureName`, `linkTypeTargetFeatureName` | Slot features: links to other annotations, each with a role |
| `remember` | Keep the last value for the next annotation |
| `visible`, `includeInHover`, `curatable`, `enabled` | Display, curation and on/off settings |
| `hideUnconstraintFeature` | Hide the feature until a constraint rule applies |
| `traits` | JSON with settings for this feature type, e.g. |
| | – number: `limited`, `minimum`, `maximum`, `decimals`, `defaultValue`, `editorType` |
| | – string: `editorType` (auto, radio group, combo box, autocomplete), `defaultValue`, `keyBindings`, `multipleRows`, `dynamicSize` |

### Tagsets

| Object | Fields |
|---|---|
| `TagSet` | `name`, `description`, `language`, `createTag` (annotators may add new tags, which makes the set open) |
| `Tag` | `name`, `description`, `rank` |

### Constraints language

Each project has rules of the form "if feature X has value A, then feature Y should be
B". Rules can run across layers and slot features. They **filter and reorder the
values suggested** in the editor. They do not reject a value. A rule can be marked
important, which highlights the feature, but it is still guidance, not a hard check.

### When validation runs

The main check happens when an annotator marks a document **finished**. Missing
`required` values block this. If a layer has `validationMode: always`, its
overlap, crossing and anchoring rules are checked too. The editor also enforces most
layer rules (anchoring, overlap, closed tagsets, number limits) while annotators work.

## 4. Lookup services and knowledge-base values

Both mechanisms follow the same pattern: **the CAS stores only an identifier, and the
label is looked up when the value is shown.**

### Remote lookup feature (`lookup:string`)

It must be enabled with `annotation.feature-support.lookup.enabled=true` in
`settings.properties`.

| Trait | Meaning |
|---|---|
| `remoteUrl` | Base URL of the lookup service |
| `limit` | Maximum results (default 100; the server also has a hard maximum) |
| `includeQueryContext` | Also send the annotated text as context (default true) |
| `authenticationType` / `authentication` | Optional `HEADER` auth: a header name and value |

Protocol (HTTP GET, JSON):

```
Search:  GET {remoteUrl}?q=<query>&l=<limit>[&qc=<query context>]
         → 200 [ { "id": "...", "l": "label", "d": "description" }, ... ]

Resolve: GET {remoteUrl}?id=<id>
         → 200 { "id": "...", "l": "label", "d": "description" }
         → 404 if the id is unknown
```

| JSON field | Meaning |
|---|---|
| `id` | Identifier. **This is the only thing stored** (as `uima.cas.String`) |
| `l` | Label shown in the UI |
| `d` | Description (shown in the dropdown / tooltip) |

- On display, INCEpTION calls `?id=` again to get the label and description. A cache
  keeps repeated calls cheap.
- A lookup feature can hold only one value (`multiValueMode: none`).
- `required` only checks that the id is not blank.

### Concept (knowledge-base) feature (`kb:<scope>`)

- The feature type is `kb:<IRI of the root concept>`, or `kb:<ANY_OBJECT>` for no scope.
- Value types: any, concepts only, instances only, properties only.
- Stored value: **the IRI of the concept or instance**, as `uima.cas.String`.
  A multi-valued feature stores a `uima.cas.StringArray`.
- The label and description are read from the KB (a local RDF store or a remote SPARQL
  endpoint) when the value is shown.
- Search options: full text and fuzzy matching, an exact-substring search in quotes,
  entering an IRI directly, and `term :: filter` to filter by description.

### What this means

The stored value is always an **id / IRI string with no label**. A CAS exported without
access to the lookup service or knowledge base has no human-readable labels, and neither
does anything that indexes it.

## 5. Notes for Annophis

- **Mapping to JSON Schema (D9).** String subtype `allowedValues` or a closed tagset →
  `enum` (with `description` per value); `required` → `required`; number traits →
  `minimum` / `maximum`; `multiValueMode: array` → `type: array`.
- **Keep layer settings apart from body schemas.** Anchoring, overlap and
  cross-sentence rules are about the target and the layer, not the body. They belong in
  layer configuration (open point 3 in [annotation-storage-design.md](../ms-annotation-storage/annotation-storage-design.md)).
- **Store `{ id, label }`, not only the id.** A lookup or KB value would be
  `{ "id": "<iri>", "label": "…" }`, with the id canonical and the label a snapshot.
  Search, facets and W3C export then work without a live lookup. The trade-off is that
  labels can go stale, and a re-resolve job can refresh them.
- **Reuse the lookup protocol.** The `q` / `l` / `qc` / `id` contract with `{id, l, d}`
  responses is small and easy to put on our own lookup endpoints. Then existing
  INCEpTION lookup services would work with Annophis too.
- **Field flags (open point 4).** INCEpTION's flags suggest what we need: whether a tagset
  is open (`createTag`), `required`, whether values are remembered, and display hints.
  Facetable and searchable flags are not in INCEpTION.

## Sources

- Apache UIMA References, *Type System Descriptors*:
  <https://uima.apache.org/d/uimaj-current/ref.html>
- INCEpTION User Guide (layers, features, tagsets, constraints, concept and lookup features):
  <https://inception-project.github.io/releases/34.2/docs/user-guide.html>
- INCEpTION source (exact field names), <https://github.com/inception-project/inception>:
  - `inception-model`: `AnnotationLayer`, `AnnotationFeature`, `TagSet`, `Tag`,
    `AnchoringMode`, `OverlapMode`, `ValidationMode`, `MultiValueMode`
  - `inception-feature-lookup`: `LookupEntry`, `LookupServiceImpl`,
    `LookupFeatureTraits`, `LookupFeatureSupport`
  - `inception-feature-string` / `-number`: `StringFeatureTraits`, `NumberFeatureTraits`
  - `inception-kb`: `ConceptFeatureValueType`
- Remote lookup feature PR: <https://github.com/inception-project/inception/pull/3599>
