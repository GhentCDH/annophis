import { Controller, Get, Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HealthCheck, HealthCheckService } from '@nestjs/terminus';

import type { Env } from '../config/env.schema';

@Controller('health')
export class HealthController {
  constructor(
    @Inject(HealthCheckService) private readonly health: HealthCheckService,
    @Inject(ConfigService) private readonly config: ConfigService<Env, true>,
  ) {}

  /** Platform health contract (HealthResponse without `bus`): the process is up. */
  @Get()
  status() {
    return { service: this.config.get('SERVICE_NAME', { infer: true }), status: 'ok' as const };
  }

  /** The service can handle requests. Orchestrators stop routing traffic when this fails. */
  @Get('ready')
  @HealthCheck()
  ready() {
    return this.health.check([]);
  }
}
