import { canonicalRefs } from '@annophis/contracts';
import type { Annotation, AnnotationInput, Ref, Target } from '@annophis/contracts';

import { Prisma } from '@ms-annotation/prisma';

import { OWN_REFS } from './prisma-names';

/** An annotation row with its targets and the refs it owns. Prisma names are the database names (db pull). */
export type AnnotationRow = Prisma.annotationGetPayload<{ include: { annotation_target: true; [OWN_REFS]: true } }>;
type TargetRow = AnnotationRow['annotation_target'][number];
type RefRow = AnnotationRow[typeof OWN_REFS][number];

/** Owned ref rows → API refs: `from`, `to`, then members by ordinal. */
const toRefs = (rows: RefRow[]): Ref[] =>
  canonicalRefs(
    [...rows]
      .sort((a, b) => a.ordinal - b.ordinal)
      .map((row) => ({ role: row.role as Ref['role'], annotationId: row.ref_annotation_id })),
  );

/** Removes keys whose value is undefined, so optional fields are absent rather than undefined. */
const compact = <T extends object>(value: T): T => {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
};

const toTarget = (row: TargetRow): Target => {
  return compact({
    source: row.source_uri,
    documentUri: row.document_uri ?? undefined,
    selectors: (row.selectors ?? undefined) as Target['selectors'],
    coveredText: row.covered_text ?? undefined,
  });
};

/** Database row → API representation. */
export const toAnnotation = (row: AnnotationRow): Annotation => {
  return compact({
    id: row.id,
    projectUri: row.project_uri,
    layerUri: row.layer_uri,
    schemaUri: row.schema_uri,
    kind: row.kind as Annotation['kind'],
    status: row.status,
    body: row.body as Record<string, unknown>,
    generator: row.generator ?? undefined,
    originUri: row.origin_uri ?? undefined,
    confidence: row.confidence ?? undefined,
    targets: [...row.annotation_target].sort((a, b) => a.ordinal - b.ordinal).map(toTarget),
    refs: toRefs(row[OWN_REFS]),
    creatorId: row.creator_id,
    revision: row.revision,
    createdAt: row.created_at.toISOString(),
    modifiedAt: row.modified_at.toISOString(),
    modifiedBy: row.modified_by,
  });
};

/** API targets → target rows; the position in the list becomes `ordinal`. */
export const toTargetCreates = (targets: Target[]): Omit<Prisma.annotation_targetCreateManyInput, 'annotation_id'>[] => {
  return targets.map((target, ordinal) => ({
    ordinal,
    source_uri: target.source,
    document_uri: target.documentUri ?? null,
    selectors: target.selectors ? (target.selectors as Prisma.InputJsonValue) : Prisma.DbNull,
    covered_text: target.coveredText ?? null,
  }));
};

/** API refs → ref rows: members are numbered by their position, `from`/`to` get ordinal 0. */
export const toRefCreates = (refs: Ref[]): Omit<Prisma.annotation_refCreateManyInput, 'annotation_id'>[] => {
  let member = 0;
  return refs.map((ref) => ({
    role: ref.role,
    ordinal: ref.role === 'member' ? member++ : 0,
    ref_annotation_id: ref.annotationId,
  }));
};

/** The fields a client controls; used to compare a retried create with what is stored. */
export const clientFields = (source: AnnotationInput | Annotation): AnnotationInput => {
  return compact({
    projectUri: source.projectUri,
    layerUri: source.layerUri,
    schemaUri: source.schemaUri,
    kind: source.kind,
    status: source.status,
    body: source.body,
    generator: source.generator,
    originUri: source.originUri,
    confidence: source.confidence,
    targets: source.targets,
    refs: canonicalRefs(source.refs),
  });
};
