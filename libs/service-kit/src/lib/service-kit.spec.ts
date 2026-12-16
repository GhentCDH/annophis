import { ConflictException, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { toHttpError } from './prisma-errors';
import { ProblemException, toProblemDetails } from './problem-details';
import { ZodPipe, toJsonPointer } from './zod.pipe';

const problemOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return toProblemDetails(e);
  }
  throw new Error('did not throw');
};

describe('ZodPipe', () => {
  const pipe = new ZodPipe(z.object({ name: z.string().min(1), n: z.coerce.number().default(1) }));

  it('returns the parsed value', () => {
    expect(pipe.transform({ name: 'a' }, { type: 'body' })).toEqual({ name: 'a', n: 1 });
  });

  it('rejects a bad body with 422 validation-failed and JSON pointers', () => {
    expect(problemOf(() => pipe.transform({ name: '' }, { type: 'body' }))).toMatchObject({
      type: 'urn:annophis:problem:validation-failed',
      status: 422,
      errors: [{ pointer: '/name', code: 'too_small' }],
    });
  });

  it('rejects a bad query or param with 400 invalid-parameters', () => {
    const uuid = new ZodPipe(z.uuid());
    expect(problemOf(() => uuid.transform('nope', { type: 'param', data: 'id' }))).toMatchObject({
      type: 'urn:annophis:problem:invalid-parameters',
      status: 400,
      errors: [{ parameter: 'id' }],
    });
  });
});

describe('toJsonPointer', () => {
  it('escapes ~ and /', () => {
    expect(toJsonPointer(['a/b', 0, 'c~d'])).toBe('/a~1b/0/c~0d');
  });
});

describe('toProblemDetails', () => {
  it('renders a ProblemException with its own type and extensions', () => {
    const e = new ProblemException({ status: 409, type: 'exists', title: 'Exists', extensions: { id: 'x' } });
    expect(toProblemDetails(e, '/p')).toEqual({
      type: 'urn:annophis:problem:exists',
      title: 'Exists',
      status: 409,
      instance: '/p',
      id: 'x',
    });
  });

  it('renders an HttpException as about:blank', () => {
    expect(toProblemDetails(new NotFoundException('project not found'))).toEqual({
      type: 'about:blank',
      title: 'Not Found',
      status: 404,
      detail: 'project not found',
    });
  });

  it('hides unknown errors behind a bare 500', () => {
    expect(toProblemDetails(new Error('secret internals'))).toEqual({
      type: 'about:blank',
      title: 'Internal Server Error',
      status: 500,
    });
  });
});

describe('toHttpError', () => {
  it.each`
    code       | type
    ${'P2025'} | ${NotFoundException}
    ${'P2002'} | ${ConflictException}
    ${'P2003'} | ${UnprocessableEntityException}
  `('maps $code', ({ code, type }) => {
    expect(toHttpError({ code })).toBeInstanceOf(type);
  });

  it('passes other errors through', () => {
    const e = new Error('boom');
    expect(toHttpError(e)).toBe(e);
    expect(toHttpError(null)).toBeNull();
  });
});
