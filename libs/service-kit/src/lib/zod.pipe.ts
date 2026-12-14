import { BadRequestException } from '@nestjs/common';
import type { PipeTransform } from '@nestjs/common';
import type { z } from 'zod';

/** Validates and parses a body, query or param with a contract schema: `@Body(new ZodPipe(CreateProject))`. 400 on failure. */
export class ZodPipe<T extends z.ZodType> implements PipeTransform<unknown, z.infer<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.infer<T> {
    const result = this.schema.safeParse(value);
    if (!result.success) throw new BadRequestException({ message: 'validation failed', issues: result.error.issues });
    return result.data;
  }
}
