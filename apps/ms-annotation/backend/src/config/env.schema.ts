import { z } from 'zod';

import { AbsoluteUri } from '@annophis/domain-types';

/** Every setting of the service, read from environment variables and validated at startup. */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('0.0.0.0'),
  BACKEND_PORT: z.coerce.number().int().positive().default(3000),
  /** The service's name on the platform: the audience of the gateway's internal tokens, and /health. */
  SERVICE_NAME: z.string().min(1).default('ms-annotation'),
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, 'must be a postgres:// or postgresql:// URL'),
  /** `off` disables caller authentication: local experiments only, never in production. */
  SERVICE_AUTH: z.enum(['on', 'off']).default('on'),
  /** Verifies the gateway's X-Internal-Token (HS256). Required when SERVICE_AUTH=on. */
  INTERNAL_JWT_SECRET: z.string().min(1).optional(),
  /** Comma-separated API keys accepted from other services (X-Api-Key). */
  SERVICE_API_KEYS: z.string().optional(),
  /** creatorId/modifiedBy of a user = this base + the Keycloak user id (D-6). */
  USER_URI_BASE: AbsoluteUri.default('https://id.annophis.example/users/'),
  /** creatorId/modifiedBy of a caller with an API key (keys don't identify the service yet, F-10). */
  SERVICE_CALLER_URI: AbsoluteUri.default('urn:annophis:service:unknown'),
  /** creatorId/modifiedBy when SERVICE_AUTH=off. */
  DEFAULT_USER_URI: AbsoluteUri.default('urn:annophis:user:anonymous'),
}).refine((env) => env.SERVICE_AUTH === 'off' || !!env.INTERNAL_JWT_SECRET, {
  message: 'INTERNAL_JWT_SECRET is required when SERVICE_AUTH=on',
  path: ['INTERNAL_JWT_SECRET'],
});

export type Env = z.output<typeof envSchema>;
