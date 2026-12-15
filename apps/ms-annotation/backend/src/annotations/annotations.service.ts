import { isDeepStrictEqual } from 'node:util';

import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import jsonMergePatch from 'json-merge-patch';
import { ZodValidationException } from 'nestjs-zod';

import { annotationInputSchema, createAnnotationSchema } from '@annophis/contracts';
import type {
  Annotation,
  AnnotationInput,
  AnnotationPage,
  BatchItemResult,
  BatchResponse,
  CreateAnnotationInput,
  ListAnnotationsQuery,
} from '@annophis/contracts';
import { Prisma } from '@ms-annotation/prisma';

import { AUTHORIZATION_HOOK, type AuthorizationHook } from '../auth/authorization-hook';
import { ProblemException, toProblemDetails } from '../common';
import type { Env } from '../config/env.schema';

import { buildAnnotationWhere } from './annotation-query';
import { clientFields, toAnnotation } from './annotation.mapper';
import type { AnnotationRow } from './annotation.mapper';
import { AnnotationRepository } from './annotation.repository';
import type { Db } from './annotation.repository';
import { decodeCursor, encodeCursor } from './cursor';
import { parseIfMatch } from './etag';
import { checkLimits, type Limits, limitsFrom } from './limits';
import { Problems } from './problems';
import type { RefError } from './problems';

/** The result of a create: the stored annotation, and whether this request created it (false: D32 retry). */
export type CreateOutcome = { annotation: Annotation; created: boolean };

@Injectable()
export class AnnotationsService {
  private readonly limits: Limits;
  private readonly maxBatchItems: number;

  constructor(
    @Inject(AnnotationRepository) private readonly repository: AnnotationRepository,
    @Inject(AUTHORIZATION_HOOK) private readonly authz: AuthorizationHook,
    @Inject(ConfigService) config: ConfigService<Env, true>,
  ) {
    this.maxBatchItems = config.get('LIMIT_BATCH_ITEMS', { infer: true });
    this.limits = limitsFrom({
      LIMIT_BODY_BYTES: config.get('LIMIT_BODY_BYTES', { infer: true }),
      LIMIT_TARGETS: config.get('LIMIT_TARGETS', { infer: true }),
      LIMIT_SELECTORS_PER_TARGET: config.get('LIMIT_SELECTORS_PER_TARGET', { infer: true }),
      LIMIT_SELECTOR_BYTES: config.get('LIMIT_SELECTOR_BYTES', { infer: true }),
      LIMIT_REFS: config.get('LIMIT_REFS', { infer: true }),
    });
  }

  /** D34: refuse an annotation over a size limit, listing every violation. */
  private assertWithinLimits(input: AnnotationInput): void {
    const errors = checkLimits(input, this.limits);
    if (errors.length > 0) throw Problems.overLimit(errors);
  }

  async create(input: CreateAnnotationInput, user: string): Promise<CreateOutcome> {
    try {
      return await this.repository.transaction((db) => this.createIn(db, input, user));
    } catch (error) {
      const explained = await this.explainWriteError(error, input);
      if (explained instanceof ProblemException) throw explained;
      if (explained) return explained;
      throw error;
    }
  }

  /**
   * POST /annotations:batch (P3-1…P3-5): creates in order, in one transaction, each item in a savepoint, so a
   * failing item is rolled back alone and reported with the problem the single endpoint would give, while the
   * valid items commit together. Earlier items are visible to later ref checks.
   */
  async batch(items: unknown[], user: string): Promise<BatchResponse> {
    if (items.length > this.maxBatchItems) throw Problems.tooManyItems(items.length, this.maxBatchItems);
    const results = await this.repository.transaction(
      async (db) => {
        const out: BatchItemResult[] = [];
        for (const [index, item] of items.entries()) {
          out.push(await this.batchItem(db, index, item, user));
        }
        return out;
      },
      { timeout: BATCH_TIMEOUT_MS, maxWait: 10_000 },
    );
    return { results };
  }

  private async batchItem(db: Db, index: number, item: unknown, user: string): Promise<BatchItemResult> {
    const parsed = createAnnotationSchema.safeParse(item);
    if (!parsed.success) return failed(index, new ZodValidationException(parsed.error));

    await this.repository.savepoint(db, ITEM_SAVEPOINT);
    try {
      const { annotation, created } = await this.createIn(db, parsed.data, user);
      await this.repository.releaseSavepoint(db, ITEM_SAVEPOINT);
      return { index, status: created ? 'created' : 'exists', id: annotation.id, revision: annotation.revision };
    } catch (error) {
      // A deadlock with another writer: this batch's earlier rows keep their locks, so carrying on would deadlock
      // again. Abort the whole batch (409 write-conflict, nothing stored); a retry is safe thanks to client ids.
      if (isWriteConflict(error)) throw Problems.writeConflict();
      await this.repository.rollbackToSavepoint(db, ITEM_SAVEPOINT);
      // Explain inside the batch transaction: it is usable again after the rollback, and it sees earlier items.
      const explained = await this.explainWriteError(error, parsed.data, db);
      if (explained && !(explained instanceof ProblemException)) {
        return { index, status: 'exists', id: explained.annotation.id, revision: explained.annotation.revision };
      }
      const problem = explained ?? error;
      if (problem instanceof ProblemException || problem instanceof ZodValidationException) return failed(index, problem);
      throw error; // not an item problem: the whole batch fails (and rolls back)
    }
  }

  /**
   * One create inside the caller's transaction (the single endpoint's, or a batch item's savepoint):
   * authorization, limits, the D32 match, ref checks, insert and the tombstone re-check. Throws problems.
   */
  private async createIn(db: Db, input: CreateAnnotationInput, user: string): Promise<CreateOutcome> {
    await this.authz.assertCanWrite(user, input.projectUri);
    const { id, ...fields } = input;
    this.assertWithinLimits(fields);

    if (id) {
      const existing = await this.findIdempotentMatch(id, fields, db);
      if (existing) return { annotation: existing, created: false };
    }

    await this.checkRefs(id, fields, db);
    const inserted = await this.repository.insert(id, fields, { user, now: new Date() }, db);
    // A delete of this id that committed after the pre-check: its tombstone is visible now (READ COMMITTED),
    // and throwing rolls the insert back, so a deleted id is never reused (D32).
    if (id && (await this.repository.isTombstoned(id, db))) throw Problems.idDeleted(id);
    return { annotation: toAnnotation(inserted), created: true };
  }

  /**
   * What a database error from createIn means for the client, after the transaction (or savepoint) is gone:
   * a unique violation on a client id → a concurrent create won, so the D32 match decides (an outcome, or
   * annotation-exists / annotation-id-deleted); a foreign-key violation → a referenced annotation was deleted
   * (ref-not-found). Null for anything else.
   */
  private async explainWriteError(
    error: unknown,
    input: CreateAnnotationInput,
    db?: Db,
  ): Promise<ProblemException | CreateOutcome | null> {
    // A deadlock or write conflict with a concurrent writer: nothing of this create was kept; retrying is safe (D32).
    if (isWriteConflict(error)) return Problems.writeConflict();
    const { id, ...fields } = input;
    if (id && isUniqueViolation(error)) {
      try {
        const existing = await this.findIdempotentMatch(id, fields, db);
        if (existing) return { annotation: existing, created: false };
      } catch (problem) {
        if (problem instanceof ProblemException) return problem;
        throw problem;
      }
      // The row we collided with was deleted in the meantime.
      if (await this.repository.isTombstoned(id, db)) return Problems.idDeleted(id);
    }
    return this.refsGoneProblem(error, fields, db);
  }

  /**
   * D32: an id that exists with the same content is a successful retry; with different
   * content it's a conflict. Returns null when the id is free.
   */
  private async findIdempotentMatch(id: string, fields: AnnotationInput, db?: Db): Promise<Annotation | null> {
    if (await this.repository.isTombstoned(id, db)) throw Problems.idDeleted(id);
    const row = await this.repository.findById(id, db);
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
        this.assertWithinLimits(input);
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
  private async refsGoneProblem(error: unknown, input: AnnotationInput, db?: Db) {
    if (!isForeignKeyViolation(error) || input.refs.length === 0) return null;
    const ids = [...new Set(input.refs.map((ref) => ref.annotationId))];
    const existing = new Set((await this.repository.findRefTargets(ids, db)).map((row) => row.id));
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

/** Items of a batch share one savepoint name: they run one after the other. */
const ITEM_SAVEPOINT = 'batch_item';
/** A batch of 1000 items needs more than Prisma's default 5 s interactive-transaction timeout. */
const BATCH_TIMEOUT_MS = 60_000;

/** A failed batch item: the problem the single endpoint would return, without `instance`. */
const failed = (index: number, error: unknown): BatchItemResult => {
  const problem = toProblemDetails(error);
  delete problem.instance;
  return { index, status: 'failed', problem };
};

/** How many referencing relations/chains a 409 lists. */
const MAX_REFERENCED_BY = 100;

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

const isForeignKeyViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003';

/** Prisma's P2034: a deadlock (40P01) or serialization failure (40001) with a concurrent writer. */
const isWriteConflict = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034';
