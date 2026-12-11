import { isDeepStrictEqual } from 'node:util';

import { Inject, Injectable } from '@nestjs/common';

import type { Annotation, AnnotationInput, CreateAnnotationInput } from '@annophis/contracts';
import { Prisma } from '@ms-annotation/prisma';

import { AUTHORIZATION_HOOK, type AuthorizationHook } from '../auth/authorization-hook';

import { clientFields, toAnnotation } from './annotation.mapper';
import { AnnotationRepository } from './annotation.repository';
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
      const row = await this.repository.insert(id, fields, { user, now: new Date() });
      return { annotation: toAnnotation(row), created: true };
    } catch (error) {
      // A concurrent create with the same id won the race: compare with what it stored.
      if (id && isUniqueViolation(error)) {
        const existing = await this.findIdempotentMatch(id, fields);
        if (existing) return { annotation: existing, created: false };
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
}

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
