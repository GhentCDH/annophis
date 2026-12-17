# Thesaurus Service — Direction

**Status:** Direction, not yet a spec. Out of scope for the first schema-service
implementation.
**Last updated:** 2026-12-16
**Related:** [layer-schema-model.md](../ms-annotation-layer/layer-schema-model.md) ·
[inception-uima-schema.md](../reference/inception-uima-schema.md) ·
[decision-log.md](../ms-annotation-storage/decision-log.md) (D23, O11)

## 1. Why a thesaurus service

Layers often need lists of values that are:

- **reusable:** the same list in several layers or projects (document genres, place
  types, roles)
- **open:** annotators may add a value while they work (INCEpTION's open tagsets,
  `createTag`)
- **richer than a flat list:** a hierarchy, labels in several languages, links to
  external vocabularies

A small, fixed list stays an `enum` in the layer definition. An `enum` is checked by
storage, but every change creates a new layer version, and it can't be reused or
extended while people annotate. A thesaurus service manages the other lists, outside
the layers.

## 2. Model: SKOS

Lists are stored in [SKOS](https://www.w3.org/TR/skos-reference/), the W3C standard for
thesauri and controlled vocabularies:

| SKOS | Meaning here |
|---|---|
| `ConceptScheme` | one list, e.g. `https://id.annophis.example/thesauri/document-genres` |
| `Concept` | one value, with its own URI |
| `prefLabel`, `altLabel` | multilingual labels and variants |
| `broader`, `narrower` | optional hierarchy |
| `notation` | optional short code |
| `exactMatch`, `closeMatch` | links to external vocabularies (Wikidata, Getty, …) |

SKOS is RDF, so concepts fit the JSON-LD side of the platform without conversion.
Following D23, the thesaurus service resolves its own concept and scheme URIs.

## 3. How layers use a thesaurus

A thesaurus is a **lookup service** whose lists the platform manages itself. A field uses
it as a `lookup-ref`, with the scheme as an extra lookup setting:

```yaml
- name: genre
  type: lookup-ref
  lookup: { service: thesaurus, scheme: https://id.annophis.example/thesauri/document-genres }
```

- The stored value is the usual `{id, label}`: the concept URI and a copy of its label.
  No new field type is needed.
- The service speaks the lookup protocol the platform takes over from INCEpTION
  (`?q=` to search, `?id=` to resolve, answers as `{id, l, d}`), so the editor's
  autocomplete works the same for every lookup.
- **Open lists:** an annotator with the right permission adds a concept from the editor.
  The editor creates it in the thesaurus first, then stores its `{id, label}`.

## 4. Validation

Validation never checks lookups, only the shape of the value (layer schema proposal).
So storage doesn't check that a value belongs to its scheme. The editor enforces it:
autocomplete only offers concepts from the scheme.

| | `enum` in the layer | thesaurus list |
|---|---|---|
| Who checks membership | storage, always | the editor |
| Adding a value | creates a new layer version | no new version |
| Reuse across layers | no | yes |
| Hierarchy, multilingual labels, external links | no | yes |

## 5. Open questions

- **Is editor-only checking enough?** The alternative is to copy a scheme into an `enum`
  when a layer version is published: storage then enforces it strictly, but adding a
  concept needs a new layer version. Recommendation: editor-only checking. It matches
  the lookup rule and lets lists grow. A field that must be strictly enforced uses
  `enum`.
- Who may create schemes, add concepts to an open list, and whether additions are
  reviewed.
- Label copies: concepts have several labels, but the stored `label` is one copy. Which
  language is copied, and whether copies are refreshed (O11).
- Build or reuse: compare existing tools (Skosmos, VocBench, OpenTheso) with a small
  own service.
- Whether hierarchy is used later, e.g. a search for a concept that also finds its
  narrower concepts. This belongs to the search discussion (O17).
