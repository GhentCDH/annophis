import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { AnnophisServiceModule } from '@annophis/service-kit';

import { PRISMA, prisma } from './prisma';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env.local', '.env'] }),
    // after ConfigModule: needs SERVICE_NAME; adds EventBus, OutboxRelay, /health and /hello
    AnnophisServiceModule.forRoot(),
  ],
  providers: [{ provide: PRISMA, useValue: prisma }],
  exports: [PRISMA],
})
export class AppModule {}
