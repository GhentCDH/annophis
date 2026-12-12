/**
 * Relation field names that `prisma db pull` generated for annotation_ref (schema.prisma is never edited,
 * so these are what we get). Only the repository, the mapper and the query builder use them.
 */
/** On `annotation`: the refs this annotation owns (it is the relation or chain). */
export const OWN_REFS = 'annotation_ref_annotation_ref_annotation_idToannotation' as const;
/** On `annotation_ref`: the annotation the ref points at. */
export const REF_TARGET = 'annotation_annotation_ref_ref_annotation_idToannotation' as const;
