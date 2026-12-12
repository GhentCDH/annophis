import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';

import { AnnotationsModule } from '../annotations/annotations.module';
import { AuthModule } from '../auth/auth.module';
import { AnnophisValidationPipe, ProblemDetailsFilter, validateEnv } from '../common';
import { envSchema } from '../config/env.schema';
import { HealthModule } from '../health/health.module';
import { PrismaModule } from '../prisma/prisma.module';

@Module({
  imports: [
    // Env comes from the process (the serve target loads apps/ms-annotation/.env).
    ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnv(envSchema) }),
    PrismaModule,
    HealthModule,
    AuthModule,
    AnnotationsModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: AnnophisValidationPipe },
    { provide: APP_FILTER, useClass: ProblemDetailsFilter },
  ],
})
export class AppModule {}
