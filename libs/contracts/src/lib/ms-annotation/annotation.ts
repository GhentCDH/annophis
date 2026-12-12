import { z } from 'zod';

import { targetSchema, type Target } from './target';
import { AbsoluteUri } from '@annophis/domain-types';

import { annotationId, type Ref, refSchema } from './ref';
import { statusCode } from './status-code';
import { checkStorableText } from './storable-text';

export const annotationKinds = ['span', 'document', 'relation', 'chain'] as const;
export type AnnotationKind = (typeof annotationKinds)[number];

/** The fields a client sends; everything else is owned by storage. */
const annotationFields = z.strictObject({
  projectUri: AbsoluteUri,
  layerUri: AbsoluteUri,
  schemaUri: AbsoluteUri,
  kind: z.enum(annotationKinds),
  status: statusCode,
  body: z.record(z.string(), z.unknown()),
  generator: AbsoluteUri.optional(),
  originUri: AbsoluteUri.optional(),
  confidence: z.number().min(0).max(1).optional(),
  targets: z.array(targetSchema).default([]),
  /** Relations (from/to) and chains (ordered members) point at other annotations. */
  refs: z.array(refSchema).default([]),
});

const countRole = (refs: Ref[], role: Ref['role']) => refs.filter((ref) => ref.role === role).length;

/** Structure that depends on the kind (design: "Annotation kinds"). */
const checkKindStructure = (
  value: { kind: AnnotationKind; targets: Target[]; refs: Ref[] },
  ctx: z.RefinementCtx,
): void => {
  const issue = (path: PropertyKey[], message: string) => ctx.addIssue({ code: 'custom', path, message });
  const { kind, targets, refs } = value;

  if (kind === 'span' || kind === 'document') {
    if (refs.length > 0) issue(['refs'], `a ${kind} annotation has no refs`);
  } else if (targets.length > 0) {
    issue(['targets'], `a ${kind} annotation has no targets: it points at other annotations through refs`);
  }

  if (kind === 'span') {
    if (targets.length === 0) issue(['targets'], 'a span annotation needs at least one target');
    targets.forEach((target, index) => {
      if (!target.selectors) issue(['targets', index, 'selectors'], 'a span target needs selectors');
    });
  }
  if (kind === 'document') {
    if (targets.length !== 1) issue(['targets'], 'a document annotation needs exactly one target');
    else if (targets[0]?.selectors) {
      issue(['targets', 0, 'selectors'], 'a document annotation targets the whole resource: no selectors');
    }
  }
  if (kind === 'relation') {
    if (countRole(refs, 'from') !== 1 || countRole(refs, 'to') !== 1 || countRole(refs, 'member') > 0) {
      issue(['refs'], 'a relation needs exactly one from ref and one to ref, and no member refs');
    }
  }
  if (kind === 'chain') {
    if (countRole(refs, 'member') === 0 || countRole(refs, 'from') + countRole(refs, 'to') > 0) {
      issue(['refs'], 'a chain needs at least one member ref, and no from or to refs');
    }
    const seen = new Set<string>();
    refs.forEach((ref, index) => {
      if (ref.role !== 'member') return;
      if (seen.has(ref.annotationId)) issue(['refs', index, 'annotationId'], 'a chain lists each member once');
      seen.add(ref.annotationId);
    });
  }
};

/** Body of PUT, and the result of applying a PATCH. */
export const annotationInputSchema = annotationFields.superRefine(checkKindStructure).superRefine((value, ctx) => checkStorableText(value, ctx));
export type AnnotationInput = z.output<typeof annotationInputSchema>;

/** Body of POST: like PUT, plus an optional client-supplied id (D32). */
export const createAnnotationSchema = annotationFields
  .extend({ id: annotationId.optional() })
  .superRefine(checkKindStructure)
  .superRefine((value, ctx) => checkStorableText(value, ctx));
export type CreateAnnotationInput = z.output<typeof createAnnotationSchema>;

/** What storage returns. */
export const annotationSchema = annotationFields.extend({
  id: z.uuid(),
  creatorId: AbsoluteUri,
  revision: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  modifiedAt: z.iso.datetime(),
  modifiedBy: AbsoluteUri,
});
export type Annotation = z.output<typeof annotationSchema>;
