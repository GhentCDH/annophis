import { Inject, Injectable } from '@nestjs/common';

import type { Annotation, CreateAnnotationInput } from '@annophis/contracts';

import { AUTHORIZATION_HOOK, type AuthorizationHook } from '../auth/authorization-hook';

import { toAnnotation } from './annotation.mapper';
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
    const row = await this.repository.insert(id, fields, { user, now: new Date() });
    return { annotation: toAnnotation(row), created: true };
  }

  async get(id: string, user: string): Promise<Annotation> {
    const row = await this.repository.findById(id);
    if (!row) throw (await this.repository.isTombstoned(id)) ? Problems.deleted(id) : Problems.notFound(id);
    const annotation = toAnnotation(row);
    await this.authz.assertCanRead(user, annotation);
    return annotation;
  }
}
