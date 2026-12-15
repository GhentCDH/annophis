import type { INestApplication } from '@nestjs/common';

import { PrismaService } from '../../src/prisma/prisma.service';

/** Empties all tables between tests (faster than a new container per test). */
export async function resetDatabase(app: INestApplication): Promise<void> {
  await app
    .get(PrismaService)
    .$executeRawUnsafe('TRUNCATE TABLE annotation, annotation_target, annotation_ref, annotation_tombstone CASCADE');
}
