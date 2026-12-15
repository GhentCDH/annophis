import { Injectable } from '@nestjs/common';
import type { ArgumentMetadata } from '@nestjs/common';
import { ZodValidationException, ZodValidationPipe } from 'nestjs-zod';
import type { ZodError } from 'zod';

import { ProblemException } from '../problem-details/problem.exception';

/**
 * The global validation pipe: nestjs-zod's, with one difference. A body that breaks its schema stays a
 * 422 `validation-failed` (the data is invalid); a bad query or path parameter is a 400 `invalid-parameters`
 * (the request itself is malformed), as spec §7 says.
 */
@Injectable()
export class AnnophisValidationPipe extends ZodValidationPipe {
  override transform(value: unknown, metadata: ArgumentMetadata): unknown {
    try {
      return super.transform(value, metadata);
    } catch (error) {
      if (!(error instanceof ZodValidationException) || metadata.type === 'body') throw error;
      const issues = (error.getZodError() as ZodError).issues;
      throw new ProblemException({
        status: 400,
        type: 'invalid-parameters',
        title: 'Invalid parameters',
        detail: 'One or more query or path parameters are malformed',
        extensions: {
          errors: issues.map((issue) => ({
            parameter: metadata.data ?? issue.path.map(String).join('.'),
            code: issue.code,
            message: issue.message,
          })),
        },
      });
    }
  }
}
