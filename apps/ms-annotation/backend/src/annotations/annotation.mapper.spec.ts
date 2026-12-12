import { describe, expect, it } from 'vitest';

import { clientFields, toAnnotation, toRefCreates, toTargetCreates, type AnnotationRow } from './annotation.mapper';
import { OWN_REFS } from './prisma-names';

const row: AnnotationRow = {
  id: '0199b0a0-0000-7000-8000-000000000001',
  project_uri: 'https://p.example/1',
  layer_uri: 'https://l.example/1',
  schema_uri: 'https://l.example/1/1',
  kind: 'span',
  body: { name: 'x' },
  status: 'suggested',
  creator_id: 'https://u.example/1',
  generator: null,
  origin_uri: null,
  confidence: null,
  revision: 2,
  created_at: new Date('2026-10-05T09:00:00.000Z'),
  modified_at: new Date('2026-10-05T10:00:00.000Z'),
  modified_by: 'https://u.example/1',
  annotation_target: [
    { annotation_id: 'a', ordinal: 1, source_uri: 'https://t.example/2', document_uri: null, selectors: [{ type: 'X' }], covered_text: null },
    { annotation_id: 'a', ordinal: 0, source_uri: 'https://t.example/1', document_uri: null, selectors: [{ type: 'X' }], covered_text: 'κ' },
  ],
  [OWN_REFS]: [],
};

const A = '0199b0a0-0000-7000-8000-00000000000a';
const B = '0199b0a0-0000-7000-8000-00000000000b';

describe('annotation mapper', () => {
  it('maps a row to the camelCase API shape, ordering targets and omitting nulls', () => {
    expect(toAnnotation(row)).toEqual({
      id: row.id,
      projectUri: 'https://p.example/1',
      layerUri: 'https://l.example/1',
      schemaUri: 'https://l.example/1/1',
      kind: 'span',
      status: 'suggested',
      body: { name: 'x' },
      creatorId: 'https://u.example/1',
      revision: 2,
      createdAt: '2026-10-05T09:00:00.000Z',
      modifiedAt: '2026-10-05T10:00:00.000Z',
      modifiedBy: 'https://u.example/1',
      targets: [
        { source: 'https://t.example/1', selectors: [{ type: 'X' }], coveredText: 'κ' },
        { source: 'https://t.example/2', selectors: [{ type: 'X' }] },
      ],
      refs: [],
    });
  });

  it('numbers targets by their position', () => {
    expect(toTargetCreates([{ source: 'https://a.example' }, { source: 'https://b.example' }]).map((t) => t.ordinal)).toEqual([0, 1]);
  });

  it('extracts only client content, so server fields never affect comparisons', () => {
    const fields = clientFields(toAnnotation(row));
    expect(Object.keys(fields).sort()).toEqual(['body', 'kind', 'layerUri', 'projectUri', 'refs', 'schemaUri', 'status', 'targets']);
  });

  it('maps owned refs in canonical order, members by ordinal', () => {
    const chain: AnnotationRow = {
      ...row,
      kind: 'chain',
      annotation_target: [],
      [OWN_REFS]: [
        { annotation_id: row.id, role: 'member', ordinal: 1, ref_annotation_id: B },
        { annotation_id: row.id, role: 'member', ordinal: 0, ref_annotation_id: A },
      ],
    };
    expect(toAnnotation(chain).refs).toEqual([
      { role: 'member', annotationId: A },
      { role: 'member', annotationId: B },
    ]);
  });

  it('numbers members by position and gives from/to ordinal 0', () => {
    const creates = toRefCreates([
      { role: 'from', annotationId: A },
      { role: 'to', annotationId: B },
      { role: 'member', annotationId: B },
      { role: 'member', annotationId: A },
    ]);
    expect(creates.map((c) => [c.role, c.ordinal, c.ref_annotation_id])).toEqual([
      ['from', 0, A],
      ['to', 0, B],
      ['member', 0, B],
      ['member', 1, A],
    ]);
  });
});
