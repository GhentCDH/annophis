import { Inject, Injectable } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '@ms-annotation/prisma';

import type { Env } from '../config/env.schema';

/** `?schema=ms_annotation` in the URL: the adapter needs it explicitly (like the other services' data sources). */
const schemaOf = (url: string) => new URLSearchParams(url.split('?')[1] ?? '').get('schema') ?? undefined;

/** The Prisma client as a Nest provider: one connection pool per service instance. */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor(@Inject(ConfigService) config: ConfigService<Env, true>) {
    const url = config.get('DATABASE_URL', { infer: true });
    const schema = schemaOf(url);
    super({ adapter: new PrismaPg({ connectionString: url }, schema ? { schema } : undefined) });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
