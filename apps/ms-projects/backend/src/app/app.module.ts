import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { AnnophisServiceModule } from '@annophis/service-kit';

import { CorporaController } from './corpora.controller';
import { PRISMA, prisma } from './prisma';
import { ProjectsController } from './projects.controller';
import { UsersController } from './users.controller';

@Module({
  controllers: [ProjectsController, CorporaController, UsersController],
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env.local', '.env'] }),
    // after ConfigModule: needs SERVICE_NAME; adds /health, /hello, service auth and problem details
    AnnophisServiceModule.forRoot(),
  ],
  providers: [{ provide: PRISMA, useValue: prisma }],
  exports: [PRISMA],
})
export class AppModule {}
