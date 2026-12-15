import { Global, Module } from '@nestjs/common';

import { ServiceAuthGuard } from '@annophis/service-auth';

import { AllowAllAuthorizationHook, AUTHORIZATION_HOOK } from './authorization-hook';

@Global()
@Module({
  providers: [ServiceAuthGuard, { provide: AUTHORIZATION_HOOK, useClass: AllowAllAuthorizationHook }],
  exports: [ServiceAuthGuard, AUTHORIZATION_HOOK],
})
export class AuthModule {}
