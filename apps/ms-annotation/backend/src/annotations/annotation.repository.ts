import { Inject, Injectable } from '@nestjs/common';

import type { AnnotationInput } from '@annophis/contracts';

import { type Prisma } from '@ms-annotation/prisma';
import { PrismaService } from '../prisma/prisma.service';

import { type AnnotationRow, toRefCreates, toTargetCreates } from './annotation.mapper';
import { OWN_REFS } from './prisma-names';

export type Db = Prisma.TransactionClient;

export type WriteContext = {
  /** The acting user's URI. */
  user: string;
  now: Date;
};

/** Everything an annotation's representation needs: its targets and the refs it owns. */
const withContent = {
  annotation_target: { orderBy: { ordinal: 'asc' } },
  [OWN_REFS]: { orderBy: [{ role: 'asc' }, { ordinal: 'asc' }] },
} satisfies Prisma.annotationInclude;

const scalarFields = (fields: AnnotationInput) => {
  return {
    project_uri: fields.projectUri,
    layer_uri: fields.layerUri,
    schema_uri: fields.schemaUri,
    kind: fields.kind,
    status: fields.status,
    body: fields.body as Prisma.InputJsonValue,
    generator: fields.generator ?? null,
    origin_uri: fields.originUri ?? null,
    confidence: fields.confidence ?? null,
  };
};

/** All Prisma queries for annotations. Business rules live in AnnotationsService. */
@Injectable()
export class AnnotationRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  transaction<T>(fn: (db: Db) => Promise<T>, options?: { timeout?: number; maxWait?: number }): Promise<T> {
    return this.prisma.$transaction(fn, options);
  }

  /** Savepoints let a batch roll back one item without losing the others (`name` is a fixed identifier). */
  async savepoint(db: Db, name: string): Promise<void> {
    await db.$executeRawUnsafe(`SAVEPOINT ${name}`);
  }

  async releaseSavepoint(db: Db, name: string): Promise<void> {
    await db.$executeRawUnsafe(`RELEASE SAVEPOINT ${name}`);
  }

  async rollbackToSavepoint(db: Db, name: string): Promise<void> {
    await db.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${name}`);
  }

  findById(id: string, db: Db = this.prisma): Promise<AnnotationRow | null> {
    return db.annotation.findUnique({ where: { id }, include: withContent });
  }

  async isTombstoned(id: string, db: Db = this.prisma): Promise<boolean> {
    return (await db.annotation_tombstone.count({ where: { id } })) > 0;
  }

  /** Without an id, the database assigns one (uuidv7()). */
  insert(id: string | undefined, fields: AnnotationInput, ctx: WriteContext, db: Db = this.prisma): Promise<AnnotationRow> {
    return db.annotation.create({
      data: {
        ...(id ? { id } : {}),
        ...scalarFields(fields),
        creator_id: ctx.user,
        created_at: ctx.now,
        modified_at: ctx.now,
        modified_by: ctx.user,
        annotation_target: { createMany: { data: toTargetCreates(fields.targets) } },
        [OWN_REFS]: { createMany: { data: toRefCreates(fields.refs) } },
      },
      include: withContent,
    });
  }

  /** Replaces content, targets and refs if the stored revision is `expectedRevision`; null otherwise. */
  async replace(
    id: string,
    expectedRevision: number,
    fields: AnnotationInput,
    ctx: WriteContext,
    db: Db,
  ): Promise<AnnotationRow | null> {
    const { count } = await db.annotation.updateMany({
      where: { id, revision: expectedRevision },
      data: { ...scalarFields(fields), revision: { increment: 1 }, modified_at: ctx.now, modified_by: ctx.user },
    });
    if (count === 0) return null;

    await db.annotation_target.deleteMany({ where: { annotation_id: id } });
    await db.annotation_target.createMany({
      data: toTargetCreates(fields.targets).map((target) => ({ ...target, annotation_id: id })),
    });
    await db.annotation_ref.deleteMany({ where: { annotation_id: id } });
    await db.annotation_ref.createMany({ data: toRefCreates(fields.refs).map((ref) => ({ ...ref, annotation_id: id })) });
    return db.annotation.findUniqueOrThrow({ where: { id }, include: withContent });
  }

  /** The annotations these ids point at that still exist, with their project. */
  findRefTargets(ids: string[], db: Db = this.prisma): Promise<{ id: string; project_uri: string }[]> {
    return db.annotation.findMany({ where: { id: { in: ids } }, select: { id: true, project_uri: true } });
  }

  /** Ids of the relations and chains that reference `id` (any role), at most `take`, in id order. */
  async findReferencedBy(id: string, take: number, db: Db = this.prisma): Promise<string[]> {
    const rows = await db.annotation_ref.findMany({
      where: { ref_annotation_id: id },
      select: { annotation_id: true },
      distinct: ['annotation_id'],
      orderBy: { annotation_id: 'asc' },
      take,
    });
    return rows.map((row) => row.annotation_id);
  }

  /** Deletes (its targets and own refs cascade) and records a tombstone, if the revision matches. */
  async deleteWithTombstone(id: string, expectedRevision: number, ctx: WriteContext, db: Db): Promise<boolean> {
    const { count } = await db.annotation.deleteMany({ where: { id, revision: expectedRevision } });
    if (count === 0) return false;
    await db.annotation_tombstone.create({ data: { id, deleted_at: ctx.now, deleted_by: ctx.user } });
    return true;
  }

  /** Keyset pagination on id: stable even when rows are added or deleted between pages. */
  list(where: Prisma.annotationWhereInput, take: number, afterId?: string): Promise<AnnotationRow[]> {
    return this.prisma.annotation.findMany({
      where: afterId ? { AND: [where, { id: { gt: afterId } }] } : where,
      include: withContent,
      orderBy: { id: 'asc' },
      take,
    });
  }
}
