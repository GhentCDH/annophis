import { createParamDecorator, type ExecutionContext } from '@nestjs/common';

import type { Caller } from '@annophis/service-auth';

import { envSchema } from '../config/env.schema';

import { toActingUser } from './acting-user';

/** The acting user's URI, from the caller ServiceAuthGuard put on the request. */
export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext): string => {
  const request = context.switchToHttp().getRequest<{ caller?: Caller }>();
  // Param decorators can't inject; the env was validated at startup, so parsing it again is safe and cheap.
  return toActingUser(request.caller, envSchema.parse(process.env));
});
