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
  /** D34 limits (design §4 "Limits"); over a field limit → 422 with a pointer, over the item count → 413. */
  LIMIT_BATCH_ITEMS: z.coerce.number().int().positive().default(1000),
  LIMIT_BODY_BYTES: z.coerce.number().int().positive().default(65536),
  LIMIT_TARGETS: z.coerce.number().int().positive().default(100),
  LIMIT_SELECTORS_PER_TARGET: z.coerce.number().int().positive().default(50),
  LIMIT_SELECTOR_BYTES: z.coerce.number().int().positive().default(65536),
  /** Refs per annotation (not in D34: bounds chains). */
  LIMIT_REFS: z.coerce.number().int().positive().default(1000),
  /** HTTP request body limit (body-parser syntax, e.g. 10mb); larger requests get 413. */
  MAX_REQUEST_BYTES: z.string().regex(/^\d+(b|kb|mb)?$/i, 'a size like 10mb').default('10mb'),
}).refine((env) => env.SERVICE_AUTH === 'off' || !!env.INTERNAL_JWT_SECRET, {
  message: 'INTERNAL_JWT_SECRET is required when SERVICE_AUTH=on',
  path: ['INTERNAL_JWT_SECRET'],
});

export type Env = z.output<typeof envSchema>;
