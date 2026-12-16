import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { AnnophisServiceModule } from '@annophis/service-kit';

import { PRISMA, prisma } from './prisma';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env.local', '.env'] }),
    // after ConfigModule: needs SERVICE_NAME; adds /health, /hello, service auth and problem details
    AnnophisServiceModule.forRoot(),
  ],
  providers: [{ provide: PRISMA, useValue: prisma }],
  exports: [PRISMA],
})
export class AppModule {}
