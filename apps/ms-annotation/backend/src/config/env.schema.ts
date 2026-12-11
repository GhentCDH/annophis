import { z } from 'zod';

/** Every setting of the service, read from environment variables and validated at startup. */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('0.0.0.0'),
  BACKEND_PORT: z.coerce.number().int().positive().default(3000),
  /** The service's name on the platform: the audience of the gateway's internal tokens, and /health. */
  SERVICE_NAME: z.string().min(1).default('ms-annotation'),
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, 'must be a postgres:// or postgresql:// URL'),
});

export type Env = z.output<typeof envSchema>;
