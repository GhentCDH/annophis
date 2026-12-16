import { PrismaClient } from '@ms-projects/generated-default-client';
import { PrismaPg } from '@prisma/adapter-pg';

const connectionString = process.env.DATABASE_URL ?? '';
const schema = new URLSearchParams(connectionString.split('?')[1] ?? '').get('schema') ?? undefined;

/** Nest token for the service's Prisma client. */
export const PRISMA = Symbol('PRISMA');

export const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }, schema ? { schema } : undefined) });
