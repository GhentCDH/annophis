import type { AnnotationInput } from '@annophis/contracts';

export const PROJECT = 'https://id.annophis.example/projects/evwrit';
export const TEXT = 'https://id.annophis.example/texts/p-oxy-123';
export const TEXT_V3 = `${TEXT}/versions/3`;
export const TEST_USER = 'https://id.annophis.example/users/test';
export const OTHER_USER = 'https://id.annophis.example/users/other';

/** A valid span annotation in polytonic Greek (NFC). */
export function aSpanAnnotation(overrides: Partial<AnnotationInput> & { id?: string } = {}): AnnotationInput & { id?: string } {
  return {
    projectUri: PROJECT,
    layerUri: 'https://id.annophis.example/layers/person-mention',
    schemaUri: 'https://id.annophis.example/layers/person-mention/3',
    kind: 'span',
    status: 'suggested',
    body: { name: 'Αὐρήλιος Ἰσίδωρος', role: 'sender' },
    targets: [
      {
        source: TEXT_V3,
        documentUri: TEXT,
        selectors: [
          { type: 'TextPositionSelector', start: 10, end: 27 },
          { type: 'TextQuoteSelector', exact: 'Αὐρήλιος Ἰσίδωρος' },
        ],
        coveredText: 'Αὐρήλιος Ἰσίδωρος',
      },
    ],
    refs: [],
    ...overrides,
  };
}

/** A relation between two annotations (no targets: it points at them through refs). */
export const aRelation = (
  fromId: string,
  toId: string,
  overrides: Partial<AnnotationInput> & { id?: string } = {},
): AnnotationInput & { id?: string } => ({
  projectUri: PROJECT,
  layerUri: 'https://id.annophis.example/layers/relations',
  schemaUri: 'https://id.annophis.example/layers/relations/1',
  kind: 'relation',
  status: 'suggested',
  body: { type: 'son-of' },
  targets: [],
  refs: [
    { role: 'from', annotationId: fromId },
    { role: 'to', annotationId: toId },
  ],
  ...overrides,
});

/** A chain of annotations, in the given order. */
export const aChain = (memberIds: string[], overrides: Partial<AnnotationInput> & { id?: string } = {}): AnnotationInput & { id?: string } => ({
  projectUri: PROJECT,
  layerUri: 'https://id.annophis.example/layers/chains',
  schemaUri: 'https://id.annophis.example/layers/chains/1',
  kind: 'chain',
  status: 'suggested',
  body: { referent: 'Aurelius Isidorus' },
  targets: [],
  refs: memberIds.map((annotationId) => ({ role: 'member' as const, annotationId })),
  ...overrides,
});
