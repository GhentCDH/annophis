import { canonicalRefs } from '@annophis/contracts';
import type { Annotation, AnnotationInput, Target } from '@annophis/contracts';

import { Prisma } from '@ms-annotation/prisma';

/** An annotation row with its targets. Prisma names are the database names (db pull). */
export type AnnotationRow = Prisma.annotationGetPayload<{ include: { annotation_target: true } }>;
type TargetRow = AnnotationRow['annotation_target'][number];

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
    refs: [], // read from annotation_ref in Task 2.4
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
