import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ZodValidationException } from 'nestjs-zod';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { toJsonPointer } from './json-pointer';
import { PROBLEM_TYPE_PREFIX, toProblemDetails } from './problem-details';
import { ProblemException } from './problem.exception';

describe('toJsonPointer', () => {
  it('builds an RFC 6901 pointer and escapes ~ and /', () => {
    expect(toJsonPointer(['body', 'a/b', 'c~d', 0])).toBe('/body/a~1b/c~0d/0');
    expect(toJsonPointer([])).toBe('');
  });
});

describe('toProblemDetails', () => {
  it('maps a ProblemException with its type, extensions and instance', () => {
    const problem = toProblemDetails(
      new ProblemException({
        status: 409,
        type: 'annotation-exists',
        title: 'Annotation already exists',
        detail: 'different content',
        extensions: { currentRevision: 3 },
      }),
      '/annotations/x',
    );
    expect(problem).toEqual({
      type: `${PROBLEM_TYPE_PREFIX}annotation-exists`,
      title: 'Annotation already exists',
      status: 409,
      detail: 'different content',
      instance: '/annotations/x',
      currentRevision: 3,
    });
  });

  it('maps a Zod validation failure to 422 with JSON pointers', () => {
    const result = z.object({ body: z.object({ role: z.string() }) }).safeParse({ body: { role: 1 } });
    if (result.success) throw new Error('expected failure');
    const problem = toProblemDetails(new ZodValidationException(result.error));
    expect(problem.status).toBe(422);
    expect(problem.type).toBe(`${PROBLEM_TYPE_PREFIX}validation-failed`);
    expect(problem['errors']).toEqual([
      expect.objectContaining({ pointer: '/body/role', code: 'invalid_type' }),
    ]);
  });

  it('maps a built-in Nest HttpException using its error text as title', () => {
    const problem = toProblemDetails(new NotFoundException('Cannot GET /nope'));
    expect(problem).toMatchObject({ type: 'about:blank', title: 'Not Found', status: 404, detail: 'Cannot GET /nope' });
    expect(toProblemDetails(new BadRequestException()).status).toBe(400);
  });

  it('maps a body-parser error (http-errors object) to its 4xx status', () => {
    const error = Object.assign(new Error('Unexpected token } in JSON'), { status: 400, expose: true, type: 'entity.parse.failed' });
    expect(toProblemDetails(error)).toMatchObject({ status: 400, title: 'Bad Request', detail: 'Unexpected token } in JSON' });
  });

  it('hides unexpected errors behind a 500', () => {
    expect(toProblemDetails(new Error('db password is hunter2'))).toEqual({
      type: 'about:blank',
      title: 'Internal Server Error',
      status: 500,
    });
  });
});
