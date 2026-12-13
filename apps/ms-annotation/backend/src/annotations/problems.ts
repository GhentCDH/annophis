import { ProblemException } from '../common';

import type { LimitError } from './limits';

/** One invalid ref in a 422 (design §5, check 3). */
export type RefError = { pointer: string; code: 'ref-not-found' | 'ref-other-project' | 'ref-self'; message: string };

/** Every error the annotations API can return, in one place. */
export const Problems = {
  notFound: (id: string) =>
    new ProblemException({ status: 404, type: 'annotation-not-found', title: 'Annotation not found', detail: `No annotation with id ${id}` }),
  deleted: (id: string) =>
    new ProblemException({ status: 410, type: 'annotation-deleted', title: 'Annotation deleted', detail: `Annotation ${id} was deleted` }),
  exists: (id: string, currentRevision: number) =>
    new ProblemException({
      status: 409,
      type: 'annotation-exists',
      title: 'Annotation already exists',
      detail: `An annotation with id ${id} already exists with different content`,
      extensions: { currentRevision: currentRevision },
    }),
  idDeleted: (id: string) =>
    new ProblemException({ status: 409, type: 'annotation-id-deleted', title: 'Id was used before', detail: `Id ${id} belonged to a deleted annotation; ids are never reused` }),
  preconditionRequired: () =>
    new ProblemException({ status: 428, type: 'precondition-required', title: 'If-Match required', detail: 'Send If-Match with the ETag of the revision you are changing' }),
  invalidIfMatch: () =>
    new ProblemException({ status: 400, type: 'invalid-if-match', title: 'Invalid If-Match header', detail: 'Expected an ETag like "3"' }),
  revisionMismatch: (currentRevision: number) =>
    new ProblemException({
      status: 412,
      type: 'revision-mismatch',
      title: 'Annotation was changed',
      detail: 'The annotation has a newer revision; reload it and apply your change again',
      extensions: { currentRevision: currentRevision },
    }),
  projectImmutable: () =>
    new ProblemException({ status: 409, type: 'project-immutable', title: 'Project cannot change', detail: 'projectUri of an existing annotation cannot be changed' }),
  missingFilter: () =>
    new ProblemException({ status: 400, type: 'missing-filter', title: 'Missing filter', detail: 'Give at least one of: project, target, schema, origin, ref, refTarget' }),
  invalidCursor: () =>
    new ProblemException({ status: 400, type: 'invalid-cursor', title: 'Invalid cursor', detail: 'Use the nextCursor value of a previous page' }),
  invalidRefs: (errors: RefError[]) =>
    new ProblemException({ status: 422, type: 'validation-failed', title: 'Validation failed', extensions: { errors } }),
  referenced: (id: string, referencedBy: string[]) =>
    new ProblemException({
      status: 409,
      type: 'annotation-referenced',
      title: 'Annotation is referenced',
      detail: `Annotation ${id} is referenced by relations or chains; delete those first`,
      extensions: { referencedBy },
    }),
  overLimit: (errors: LimitError[]) =>
    new ProblemException({ status: 422, type: 'validation-failed', title: 'Validation failed', extensions: { errors } }),
  tooManyItems: (count: number, max: number) =>
    new ProblemException({
      status: 413,
      type: 'too-many-items',
      title: 'Too many items',
      detail: `A batch takes at most ${max} items; this one has ${count}`,
    }),
  writeConflict: () =>
    new ProblemException({
      status: 409,
      type: 'write-conflict',
      title: 'Concurrent write conflict',
      detail: 'Another request wrote the same annotations at the same time; nothing of this request was stored, send it again',
    }),
};
