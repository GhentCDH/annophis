import type { ArgumentMetadata, PipeTransform } from '@nestjs/common';
import type { z } from 'zod';

import { ProblemException } from './problem-details';

/** RFC 6901 JSON pointer for a validation path: ['members', 0, 'role'] → '/members/0/role'. */
export const toJsonPointer = (path: ReadonlyArray<PropertyKey>): string =>
  path.map((segment) => '/' + String(segment).replace(/~/g, '~0').replace(/\//g, '~1')).join('');

/**
 * Validates and parses a body, query or param with a contract schema: `@Body(new ZodPipe(CreateProject))`.
 * A bad body is a 422 `validation-failed` (the data is invalid); a bad query or path parameter is a
 * 400 `invalid-parameters` (the request is malformed). Same rule and shape as ms-annotation.
 */
export class ZodPipe<T extends z.ZodType> implements PipeTransform<unknown, z.infer<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown, metadata?: ArgumentMetadata): z.infer<T> {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    const { issues } = result.error;

    if (metadata?.type === 'body')
      throw new ProblemException({
        status: 422,
        type: 'validation-failed',
        title: 'Validation failed',
        extensions: {
          errors: issues.map((i) => ({ pointer: toJsonPointer(i.path), code: i.code, message: i.message })),
        },
      });

    throw new ProblemException({
      status: 400,
      type: 'invalid-parameters',
      title: 'Invalid parameters',
      detail: 'One or more query or path parameters are malformed',
      extensions: {
        errors: issues.map((i) => ({
          parameter: metadata?.data ?? i.path.map(String).join('.'),
          code: i.code,
          message: i.message,
        })),
      },
    });
  }
}
