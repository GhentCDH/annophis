import { describe, expect, it } from 'vitest';

import { buildAnnotationWhere } from './annotation-query';
import { OWN_REFS, REF_TARGET } from './prisma-names';

describe('buildAnnotationWhere', () => {
  it('matches a target on the versioned source or the unversioned document', () => {
    expect(buildAnnotationWhere({ target: 'https://t.example/1', limit: 10 }, null)).toEqual({
      AND: [{ annotation_target: { some: { OR: [{ source_uri: 'https://t.example/1' }, { document_uri: 'https://t.example/1' }] } } }],
    });
  });

  it('matches all versions of a schema with schemaPrefix', () => {
    expect(buildAnnotationWhere({ schema: 'https://l.example/x/', schemaPrefix: true, limit: 10 }, null)).toEqual({
      AND: [{ schema_uri: { startsWith: 'https://l.example/x/' } }],
    });
  });

  it('combines filters and the authorization scope', () => {
    expect(
      buildAnnotationWhere({ project: 'https://p.example/1', status: 'accepted', origin: 'urn:run:1', limit: 10 }, { projectUris: ['https://p.example/1'] }),
    ).toEqual({
      AND: [
        { project_uri: 'https://p.example/1' },
        { status: 'accepted' },
        { origin_uri: 'urn:run:1' },
        { project_uri: { in: ['https://p.example/1'] } },
      ],
    });
  });

  it('matches relations and chains that point at an annotation (any role)', () => {
    const X = '0199b0a0-0000-7000-8000-00000000000a';
    expect(buildAnnotationWhere({ ref: X, limit: 10 }, null)).toEqual({ AND: [{ [OWN_REFS]: { some: { ref_annotation_id: X } } }] });
  });

  it('matches relations and chains that point at annotations on a text, versioned or not', () => {
    const text = 'https://t.example/1';
    expect(buildAnnotationWhere({ refTarget: text, limit: 10 }, null)).toEqual({
      AND: [
        {
          [OWN_REFS]: {
            some: { [REF_TARGET]: { annotation_target: { some: { OR: [{ source_uri: text }, { document_uri: text }] } } } },
          },
        },
      ],
    });
  });
});
