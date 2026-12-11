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
      throw error;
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
    return this.repository.transaction(async (db) => {
      const current = await this.loadExisting(id, db);
      await this.authz.assertCanWrite(user, current.project_uri);
      if (input.projectUri !== current.project_uri) throw Problems.projectImmutable();
      if (expected !== current.revision) throw Problems.revisionMismatch(current.revision);

      const row = await this.repository.replace(id, current.revision, input, { user, now: new Date() }, db);
      if (!row) throw Problems.revisionMismatch(current.revision + 1); // changed between read and write
      return toAnnotation(row);
    });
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
    await this.repository.transaction(async (db) => {
      const current = await this.loadExisting(id, db);
      await this.authz.assertCanWrite(user, current.project_uri);
      if (expected !== current.revision) throw Problems.revisionMismatch(current.revision);

      const deleted = await this.repository.deleteWithTombstone(id, current.revision, { user, now: new Date() }, db);
      if (!deleted) throw Problems.revisionMismatch(current.revision + 1);
    });
  }

  async list(query: ListAnnotationsQuery, user: string): Promise<AnnotationPage> {
    if (!query.project && !query.target && !query.schema && !query.origin) throw Problems.missingFilter();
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

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
