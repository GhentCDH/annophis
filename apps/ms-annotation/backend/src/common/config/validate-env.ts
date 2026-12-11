import { z } from 'zod';

/**
 * Builds the `validate` function for @nestjs/config's ConfigModule.forRoot().
 * The service refuses to start, listing every invalid variable, if the env doesn't match.
 */
export const validateEnv =
  <T extends z.ZodType>(schema: T) =>
  (raw: Record<string, unknown>): z.output<T> => {
    const result = schema.safeParse(raw);
    if (!result.success) {
      throw new Error(`Invalid environment configuration:\n${z.prettifyError(result.error)}`);
    }
    return result.data;
  };
