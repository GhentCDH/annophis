import { BadRequestException, ConflictException, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { toHttpError } from './prisma-errors';
import { ZodPipe } from './zod.pipe';

describe('ZodPipe', () => {
  const pipe = new ZodPipe(z.object({ name: z.string().min(1), n: z.coerce.number().default(1) }));

  it('returns the parsed value', () => {
    expect(pipe.transform({ name: 'a' })).toEqual({ name: 'a', n: 1 });
  });

  it('throws 400 with the issues', () => {
    expect(() => pipe.transform({ name: '' })).toThrow(BadRequestException);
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
