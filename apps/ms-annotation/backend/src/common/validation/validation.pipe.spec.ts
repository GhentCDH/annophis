import { createZodDto, ZodValidationException } from 'nestjs-zod';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { ProblemException } from '../problem-details/problem.exception';

import { AnnophisValidationPipe } from './validation.pipe';

class QueryDto extends createZodDto(z.strictObject({ limit: z.coerce.number().int().max(10) })) {}
class BodyDto extends createZodDto(z.strictObject({ name: z.string() })) {}

const capture = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (error) {
    return error;
  }
  return undefined;
};

describe('AnnophisValidationPipe', () => {
  it('turns query errors into a 400 invalid-parameters problem naming the parameter', () => {
    const error = capture(() => new AnnophisValidationPipe().transform({ limit: 'abc' }, { type: 'query', metatype: QueryDto }));
    expect(error).toBeInstanceOf(ProblemException);
    expect((error as ProblemException).problem).toMatchObject({
      status: 400,
      type: 'invalid-parameters',
      extensions: { errors: [expect.objectContaining({ parameter: 'limit', code: 'invalid_type' })] },
    });
  });

  it('leaves body errors to the 422 validation-failed path', () => {
    const error = capture(() => new AnnophisValidationPipe().transform({ name: 1 }, { type: 'body', metatype: BodyDto }));
    expect(error).toBeInstanceOf(ZodValidationException);
  });

  it('passes valid values through, coerced', () => {
    expect(new AnnophisValidationPipe().transform({ limit: '3' }, { type: 'query', metatype: QueryDto })).toEqual({ limit: 3 });
  });
});
