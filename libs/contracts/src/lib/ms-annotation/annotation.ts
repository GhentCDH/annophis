import { z } from 'zod';

import { targetSchema, type Target } from './target';
import { AbsoluteUri } from '@annophis/domain-types';

import { statusCode } from './status-code';
import { checkStorableText } from './storable-text';

export const annotationKinds = ['span', 'document', 'relation', 'chain'] as const;
/** Kinds storage accepts in this phase; relation and chain arrive with refs in phase 2. */
export const supportedKinds = ['span', 'document'] as const;
export type SupportedKind = (typeof supportedKinds)[number];

/** The fields a client sends; everything else is owned by storage. */
const annotationFields = z.strictObject({
  projectUri: AbsoluteUri,
  layerUri: AbsoluteUri,
  schemaUri: AbsoluteUri,
  kind: z.enum(supportedKinds),
  status: statusCode,
  body: z.record(z.string(), z.unknown()),
  generator: AbsoluteUri.optional(),
  originUri: AbsoluteUri.optional(),
  confidence: z.number().min(0).max(1).optional(),
  targets: z.array(targetSchema).default([]),
});

/** Structure that depends on the kind (design: "Annotation kinds"). */
const checkKindStructure = (value: { kind: SupportedKind; targets: Target[] }, ctx: z.RefinementCtx): void => {
  if (value.kind === 'span') {
    if (value.targets.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['targets'], message: 'a span annotation needs at least one target' });
    }
    value.targets.forEach((target, index) => {
      if (!target.selectors) {
        ctx.addIssue({ code: 'custom', path: ['targets', index, 'selectors'], message: 'a span target needs selectors' });
      }
    });
  }
  if (value.kind === 'document') {
    if (value.targets.length !== 1) {
      ctx.addIssue({ code: 'custom', path: ['targets'], message: 'a document annotation needs exactly one target' });
    } else if (value.targets[0]?.selectors) {
      ctx.addIssue({
        code: 'custom',
        path: ['targets', 0, 'selectors'],
        message: 'a document annotation targets the whole resource: no selectors',
      });
    }
  }
};

/** Body of PUT, and the result of applying a PATCH. */
export const annotationInputSchema = annotationFields.superRefine(checkKindStructure).superRefine((value, ctx) => checkStorableText(value, ctx));
export type AnnotationInput = z.output<typeof annotationInputSchema>;

/** Body of POST: like PUT, plus an optional client-supplied id (D32). */
export const createAnnotationSchema = annotationFields
  .extend({ id: z.uuid().optional() })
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
