import { Controller, Get, Global, Inject, Module, Req } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';

import { Public, ServiceAuthGuard } from '@annophis/service-auth';
import type { Caller } from '@annophis/service-auth';

import { PrismaErrorInterceptor } from './prisma-errors';
import { ProblemDetailsFilter } from './problem-details';

export type ServiceOptions = {
  service: string;
};

const SERVICE_OPTIONS = Symbol('SERVICE_OPTIONS');

// Explicit @Inject everywhere: `pnpm dev` runs tsx (esbuild), which emits no decorator metadata.
@Controller()
class HealthController {
  constructor(@Inject(SERVICE_OPTIONS) private readonly o: ServiceOptions) {}

  @Public()
  @Get('health')
  health() {
    return { service: this.o.service, status: 'ok' };
  }

  /** Sample guarded domain route: echoes who called, i.e. the user from the gateway's internal token or `{ type: 'service' }` for an API key. */
  @Get('hello')
  hello(@Req() req: { caller?: Caller }) {
    return { service: this.o.service, caller: req.caller ?? null };
  }
}

/**
 * Wiring every Annophis backend imports once: `AnnophisServiceModule.forRoot()`.
 * The service name defaults to SERVICE_NAME; startup fails without one.
 * Provides /health + /hello, renders errors as RFC 9457 problem documents and maps Prisma errors to them.
 * Every route needs service auth (global ServiceAuthGuard) unless it is marked `@Public()`.
 * There is no message bus here: a service that needs one wires `@annophis/events` itself.
 */
@Global()
@Module({})
export class AnnophisServiceModule {
  static forRoot(opts: Partial<ServiceOptions> = {}): DynamicModule {
    const service = opts.service ?? process.env['SERVICE_NAME'];
    if (!service) throw new Error('AnnophisServiceModule: set SERVICE_NAME (or pass { service })');
    return {
      module: AnnophisServiceModule,
      controllers: [HealthController],
      providers: [
        { provide: SERVICE_OPTIONS, useValue: { service } satisfies ServiceOptions },
        ServiceAuthGuard,
        { provide: APP_GUARD, useClass: ServiceAuthGuard },
        { provide: APP_INTERCEPTOR, useClass: PrismaErrorInterceptor },
        { provide: APP_FILTER, useClass: ProblemDetailsFilter },
      ],
      exports: [ServiceAuthGuard],
    };
  }
}
