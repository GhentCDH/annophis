import { Injectable } from '@nestjs/common';
import type { ArgumentMetadata, PipeTransform } from '@nestjs/common';
import { z } from 'zod';

import { ProblemException } from '../problem-details/problem.exception';

/**
 * A UUID path parameter: malformed → 400 `invalid-parameters` (same shape as query errors); valid → lower case,
 * so it compares correctly with the lower-case ids PostgreSQL returns (UUIDs are case-insensitive, RFC 9562).
 */
@Injectable()
export class UuidParamPipe implements PipeTransform<string, string> {
  transform(value: string, metadata: ArgumentMetadata): string {
    if (!z.uuid().safeParse(value).success) {
      throw new ProblemException({
        status: 400,
        type: 'invalid-parameters',
        title: 'Invalid parameters',
        detail: 'One or more query or path parameters are malformed',
        extensions: { errors: [{ parameter: metadata.data ?? 'id', code: 'invalid_format', message: 'must be a UUID' }] },
      });
    }
    return value.toLowerCase();
  }
}
