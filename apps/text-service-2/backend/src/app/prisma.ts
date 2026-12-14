import { PrismaClient } from '@text-service-2/generated-default-client';
import { PrismaPg } from '@prisma/adapter-pg';

import { withEntityEvents } from '@annophis/events';

const connectionString = process.env.DATABASE_URL ?? '';
const schema = new URLSearchParams(connectionString.split('?')[1] ?? '').get('schema') ?? undefined;

/** Nest token for the service's Prisma client. */
export const PRISMA = Symbol('PRISMA');

/** Every write also stores its `text-service-2.<model>.<verb>` event in the outbox, in the same transaction. */
export const prisma = withEntityEvents(
  new PrismaClient({ adapter: new PrismaPg({ connectionString }, schema ? { schema } : undefined) }),
  'text-service-2',
);
