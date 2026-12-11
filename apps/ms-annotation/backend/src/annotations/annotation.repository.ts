import { Inject, Injectable } from '@nestjs/common';

import type { AnnotationInput } from '@annophis/contracts';

import { type Prisma } from '@ms-annotation/prisma';
import { PrismaService } from '../prisma/prisma.service';

import { type AnnotationRow, toTargetCreates } from './annotation.mapper';

export type Db = Prisma.TransactionClient;

export type WriteContext = {
  /** The acting user's URI. */
  user: string;
  now: Date;
};

const withTargets = { annotation_target: { orderBy: { ordinal: 'asc' } } } as const;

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

  transaction<T>(fn: (db: Db) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(fn);
  }

  findById(id: string, db: Db = this.prisma): Promise<AnnotationRow | null> {
    return db.annotation.findUnique({ where: { id }, include: withTargets });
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
      },
      include: withTargets,
    });
  }

  /** Replaces content and targets if the stored revision is `expectedRevision`; null otherwise. */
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
    return db.annotation.findUniqueOrThrow({ where: { id }, include: withTargets });
  }

  /** Deletes (targets cascade) and records a tombstone, if the revision matches. */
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
      include: withTargets,
      orderBy: { id: 'asc' },
      take,
    });
  }
}
