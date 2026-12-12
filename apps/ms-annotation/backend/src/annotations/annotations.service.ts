import { isDeepStrictEqual } from 'node:util';

import { Inject, Injectable } from '@nestjs/common';
import jsonMergePatch from 'json-merge-patch';
import { ZodValidationException } from 'nestjs-zod';

import { annotationInputSchema } from '@annophis/contracts';
import type { Annotation, AnnotationInput, AnnotationPage, CreateAnnotationInput, ListAnnotationsQuery } from '@annophis/contracts';
import { Prisma } from '@ms-annotation/prisma';

import { AUTHORIZATION_HOOK, type AuthorizationHook } from '../auth/authorization-hook';

import { buildAnnotationWhere } from './annotation-query';
import { clientFields, toAnnotation } from './annotation.mapper';
import type { AnnotationRow } from './annotation.mapper';
import { AnnotationRepository } from './annotation.repository';
import type { Db } from './annotation.repository';
import { decodeCursor, encodeCursor } from './cursor';
import { parseIfMatch } from './etag';
import { Problems } from './problems';
import type { RefError } from './problems';

@Injectable()
export class AnnotationsService {
  constructor(
    @Inject(AnnotationRepository) private readonly repository: AnnotationRepository,
    @Inject(AUTHORIZATION_HOOK) private readonly authz: AuthorizationHook,
  ) {}

  async create(input: CreateAnnotationInput, user: string): Promise<{ annotation: Annotation; created: boolean }> {
    await this.authz.assertCanWrite(user, input.projectUri);
    const { id, ...fields } = input;

    if (id) {
      const existing = await this.findIdempotentMatch(id, fields);
      if (existing) return { annotation: existing, created: false };
    }

    try {
      const row = await this.repository.transaction(async (db) => {
        await this.checkRefs(id, fields, db);
        const inserted = await this.repository.insert(id, fields, { user, now: new Date() }, db);
        // A delete of this id that committed after the pre-check: its tombstone is visible now (READ COMMITTED),
        // and throwing rolls the insert back, so a deleted id is never reused (D32).
        if (id && (await this.repository.isTombstoned(id, db))) throw Problems.idDeleted(id);
        return inserted;
      });
      return { annotation: toAnnotation(row), created: true };
    } catch (error) {
      // A concurrent create with the same id won the race: compare with what it stored.
      if (id && isUniqueViolation(error)) {
        const existing = await this.findIdempotentMatch(id, fields);
        if (existing) return { annotation: existing, created: false };
        // The row we collided with was deleted in the meantime.
        if (await this.repository.isTombstoned(id)) throw Problems.idDeleted(id);
      }
      throw (await this.refsGoneProblem(error, fields)) ?? error;
    }
  }

  /**
   * D32: an id that exists with the same content is a successful retry; with different
   * content it's a conflict. Returns null when the id is free.
   */
  private async findIdempotentMatch(id: string, fields: AnnotationInput): Promise<Annotation | null> {
    if (await this.repository.isTombstoned(id)) throw Problems.idDeleted(id);
    const row = await this.repository.findById(id);
    if (!row) return null;
    const existing = toAnnotation(row);
    if (!isDeepStrictEqual(clientFields(existing), clientFields(fields))) {
      throw Problems.exists(id, existing.revision);
    }
    return existing;
  }

  async get(id: string, user: string): Promise<Annotation> {
    const row = await this.repository.findById(id);
    if (!row) throw (await this.repository.isTombstoned(id)) ? Problems.deleted(id) : Problems.notFound(id);
    const annotation = toAnnotation(row);
    await this.authz.assertCanRead(user, annotation);
    return annotation;
  }

  async replace(id: string, input: AnnotationInput, ifMatch: string | undefined, user: string): Promise<Annotation> {
    const expected = parseIfMatch(ifMatch);
    try {
      return await this.repository.transaction(async (db) => {
        const current = await this.loadExisting(id, db);
        await this.authz.assertCanWrite(user, current.project_uri);
        if (input.projectUri !== current.project_uri) throw Problems.projectImmutable();
        if (expected !== current.revision) throw Problems.revisionMismatch(current.revision);
        await this.checkRefs(id, input, db);

        const row = await this.repository.replace(id, current.revision, input, { user, now: new Date() }, db);
        if (!row) throw Problems.revisionMismatch(current.revision + 1); // changed between read and write
        return toAnnotation(row);
      });
    } catch (error) {
      throw (await this.refsGoneProblem(error, input)) ?? error;
    }
  }

  /**
   * Design §5, check 3: referenced annotations exist (not deleted), are in the same project, and aren't the
   * annotation itself. Runs inside the write transaction; the foreign key catches a delete that commits later.
   */
  private async checkRefs(id: string | undefined, input: AnnotationInput, db: Db): Promise<void> {
    if (input.refs.length === 0) return;
    const ids = [...new Set(input.refs.map((ref) => ref.annotationId))];
    const projects = new Map((await this.repository.findRefTargets(ids, db)).map((row) => [row.id, row.project_uri]));
    const errors = input.refs.flatMap((ref, index): RefError[] => {
      const pointer = `/refs/${index}/annotationId`;
      if (ref.annotationId === id) {
        return [{ pointer, code: 'ref-self', message: 'an annotation cannot reference itself' }];
      }
      const project = projects.get(ref.annotationId);
      if (project === undefined) {
        return [{ pointer, code: 'ref-not-found', message: `no annotation with id ${ref.annotationId}` }];
      }
      if (project !== input.projectUri) {
        return [{ pointer, code: 'ref-other-project', message: 'the referenced annotation belongs to another project' }];
      }
      return [];
    });
    if (errors.length > 0) throw Problems.invalidRefs(errors);
  }

  /**
   * A foreign-key violation while writing refs means a referenced annotation was deleted after checkRefs:
   * report it like checkRefs would (422 ref-not-found) instead of a 500. Null when `error` is something else.
   */
  private async refsGoneProblem(error: unknown, input: AnnotationInput) {
    if (!isForeignKeyViolation(error) || input.refs.length === 0) return null;
    const ids = [...new Set(input.refs.map((ref) => ref.annotationId))];
    const existing = new Set((await this.repository.findRefTargets(ids)).map((row) => row.id));
    const errors = input.refs.flatMap((ref, index): RefError[] =>
      existing.has(ref.annotationId)
        ? []
        : [{ pointer: `/refs/${index}/annotationId`, code: 'ref-not-found', message: `no annotation with id ${ref.annotationId}` }],
    );
    return errors.length > 0 ? Problems.invalidRefs(errors) : null;
  }

  async patch(id: string, patch: Record<string, unknown>, ifMatch: string | undefined, user: string): Promise<Annotation> {
    const current = await this.get(id, user);
    const merged: unknown = jsonMergePatch.apply(structuredClone(clientFields(current)), patch);
    const result = annotationInputSchema.safeParse(merged);
    if (!result.success) throw new ZodValidationException(result.error);
    return this.replace(id, result.data, ifMatch, user);
  }

  async delete(id: string, ifMatch: string | undefined, user: string): Promise<void> {
    const expected = parseIfMatch(ifMatch);
    try {
      await this.repository.transaction(async (db) => {
        const current = await this.loadExisting(id, db);
        await this.authz.assertCanWrite(user, current.project_uri);
        if (expected !== current.revision) throw Problems.revisionMismatch(current.revision);
        // D29: never delete what a relation or chain still points at.
        const referencedBy = await this.repository.findReferencedBy(id, MAX_REFERENCED_BY, db);
        if (referencedBy.length > 0) throw Problems.referenced(id, referencedBy);

        const deleted = await this.repository.deleteWithTombstone(id, current.revision, { user, now: new Date() }, db);
        if (!deleted) throw Problems.revisionMismatch(current.revision + 1);
      });
    } catch (error) {
      // A relation or chain referencing it committed after the check: the foreign key refused the delete.
      if (isForeignKeyViolation(error)) {
        throw Problems.referenced(id, await this.repository.findReferencedBy(id, MAX_REFERENCED_BY));
      }
      throw error;
    }
  }


  async list(query: ListAnnotationsQuery, user: string): Promise<AnnotationPage> {
    if (!query.project && !query.target && !query.schema && !query.origin && !query.ref && !query.refTarget) {
      throw Problems.missingFilter();
    }
    const afterId = query.cursor ? decodeCursor(query.cursor) : undefined;
    const scope = await this.authz.listScope(user);

    // One extra row tells us whether there is a next page.
    const rows = await this.repository.list(buildAnnotationWhere(query, scope), query.limit + 1, afterId);
    const items = rows.slice(0, query.limit).map(toAnnotation);
    const last = items.at(-1);
    return { items, nextCursor: rows.length > query.limit && last ? encodeCursor(last.id) : null };
  }

  /** The row to change, or 404/410. */
  private async loadExisting(id: string, db: Db): Promise<AnnotationRow> {
    const row = await this.repository.findById(id, db);
    if (row) return row;
    throw (await this.repository.isTombstoned(id, db)) ? Problems.deleted(id) : Problems.notFound(id);
  }
}

/** How many referencing relations/chains a 409 lists. */
const MAX_REFERENCED_BY = 100;

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

const isForeignKeyViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003';
