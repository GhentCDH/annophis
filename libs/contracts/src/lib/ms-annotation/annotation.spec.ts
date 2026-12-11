import { describe, expect, it } from 'vitest';

import { annotationInputSchema, createAnnotationSchema } from './annotation';

const span = {
  projectUri: 'https://id.annophis.example/projects/evwrit',
  layerUri: 'https://id.annophis.example/layers/person-mention',
  schemaUri: 'https://id.annophis.example/layers/person-mention/3',
  kind: 'span',
  status: 'suggested',
  body: { name: 'Aurelius Isidorus' },
  targets: [
    {
      source: 'https://id.annophis.example/texts/p-oxy-123/versions/3',
      selectors: [{ type: 'TextPositionSelector', start: 10, end: 27 }],
    },
  ],
};

const issuePaths = (input: unknown) => {
  const result = createAnnotationSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => i.path.join('/'));
};

describe('createAnnotationSchema', () => {
  it('accepts a span annotation and keeps unknown selector properties', () => {
    const parsed = createAnnotationSchema.parse(span);
    expect(parsed.targets[0]?.selectors?.[0]).toEqual({ type: 'TextPositionSelector', start: 10, end: 27 });
  });

  it('accepts any selector type, including ones we have never seen', () => {
    const svg = { ...span, targets: [{ source: 'urn:annophis:image:1', selectors: [{ type: 'FutureSelector', x: 1 }] }] };
    expect(createAnnotationSchema.safeParse(svg).success).toBe(true);
  });

  it('accepts an optional client-supplied uuid', () => {
    expect(createAnnotationSchema.safeParse({ ...span, id: '0199b0a0-0000-7000-8000-000000000001' }).success).toBe(true);
    expect(issuePaths({ ...span, id: 'not-a-uuid' })).toEqual(['id']);
  });

  it('requires absolute URIs', () => {
    expect(issuePaths({ ...span, projectUri: 'evwrit' })).toEqual(['projectUri']);
  });

  it('rejects unknown top-level fields', () => {
    expect(issuePaths({ ...span, project_uri: 'x' })).toEqual(['']);
  });

  it('requires a lowercase status code', () => {
    expect(issuePaths({ ...span, status: 'Accepted' })).toEqual(['status']);
  });

  it('requires selectors to be objects with a string type', () => {
    expect(issuePaths({ ...span, targets: [{ source: span.targets[0]?.source, selectors: [{ start: 1 }] }] })).toEqual([
      'targets/0/selectors/0/type',
    ]);
  });

  it('requires span targets to have selectors', () => {
    expect(issuePaths({ ...span, targets: [{ source: 'https://x.example/t' }] })).toEqual(['targets/0/selectors']);
    expect(issuePaths({ ...span, targets: [] })).toEqual(['targets']);
  });

  it('requires a document annotation to have exactly one target without selectors', () => {
    const doc = { ...span, kind: 'document', targets: [{ source: 'https://x.example/t' }] };
    expect(createAnnotationSchema.safeParse(doc).success).toBe(true);
    expect(issuePaths({ ...doc, targets: [...doc.targets, ...doc.targets] })).toEqual(['targets']);
    expect(issuePaths({ ...doc, targets: span.targets })).toEqual(['targets/0/selectors']);
  });

  it('does not accept relation or chain yet (phase 2)', () => {
    expect(issuePaths({ ...span, kind: 'relation' })).toEqual(['kind']);
  });
});

describe('text that PostgreSQL cannot store', () => {
  it('rejects NUL characters and unpaired surrogates anywhere in the annotation, with their path', () => {
    expect(issuePaths({ ...span, body: { name: 'a\u0000b' } })).toEqual(['body/name']);
    expect(issuePaths({ ...span, body: { nested: [{ ['k\u0000']: 1 }] } })).toEqual(['body/nested/0/k\u0000']);
    expect(issuePaths({ ...span, body: { name: '\ud800' } })).toEqual(['body/name']);
    expect(issuePaths({ ...span, targets: [{ ...span.targets[0], coveredText: 'x\u0000' }] })).toEqual(['targets/0/coveredText']);
  });

  it('accepts well-formed text, including characters outside the BMP', () => {
    expect(issuePaths({ ...span, body: { name: 'Αὐρήλιος 𝔸' } })).toEqual([]);
  });
});

describe('annotationInputSchema', () => {
  it('rejects server-owned fields', () => {
    const result = annotationInputSchema.safeParse({ ...span, revision: 2 });
    expect(result.success).toBe(false);
  });
});
