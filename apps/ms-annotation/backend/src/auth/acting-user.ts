import type { Caller } from '@annophis/service-auth';

import type { Env } from '../config/env.schema';

/**
 * The URI storage records as creatorId/modifiedBy for a caller (set on the request by ServiceAuthGuard):
 * a gateway user → USER_URI_BASE + the Keycloak user id; a service (API key) → SERVICE_CALLER_URI, since
 * keys don't say which service yet; no caller (SERVICE_AUTH=off) → DEFAULT_USER_URI.
 */
export const toActingUser = (
  caller: Caller | undefined,
  env: Pick<Env, 'USER_URI_BASE' | 'SERVICE_CALLER_URI' | 'DEFAULT_USER_URI'>,
): string => {
  if (!caller) return env.DEFAULT_USER_URI;
  if (caller.type === 'service') return env.SERVICE_CALLER_URI;
  return env.USER_URI_BASE + encodeURIComponent(caller.userId);
};
