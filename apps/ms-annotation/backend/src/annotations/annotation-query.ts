import type { ListAnnotationsQuery } from '@annophis/contracts';

import type { ListScope } from '../auth/authorization-hook';
import type { Prisma } from '@ms-annotation/prisma';

/** Prisma's startsWith is a LIKE: escape its wildcards (and the escape character) so they match literally. */
const escapeLike = (text: string): string => text.replace(/[\\%_]/g, '\\$&');

/** List filters → Prisma where clause. Pure, so it's unit-testable without a database. */
export const buildAnnotationWhere = (query: ListAnnotationsQuery, scope: ListScope | null): Prisma.annotationWhereInput => {
  const and: Prisma.annotationWhereInput[] = [];

  if (query.project) and.push({ project_uri: query.project });
  if (query.target) {
    and.push({ annotation_target: { some: { OR: [{ source_uri: query.target }, { document_uri: query.target }] } } });
  }
  if (query.schema) {
    and.push(query.schemaPrefix ? { schema_uri: { startsWith: escapeLike(query.schema) } } : { schema_uri: query.schema });
  }
  if (query.layer) and.push({ layer_uri: query.layer });
  if (query.kind) and.push({ kind: query.kind });
  if (query.status) and.push({ status: query.status });
  if (query.creator) and.push({ creator_id: query.creator });
  if (query.generator) and.push({ generator: query.generator });
  if (query.origin) and.push({ origin_uri: query.origin });
  if (scope) and.push({ project_uri: { in: scope.projectUris } });

  return { AND: and };
};
