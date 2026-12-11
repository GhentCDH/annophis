import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { AnnotationRepository } from '../src/annotations/annotation.repository';

import { createTestApp } from './support/create-test-app';
import { resetDatabase } from './support/database';
import { aSpanAnnotation, TEST_USER } from './support/fixtures';

describe('AnnotationRepository', () => {
  let app: NestExpressApplication;
  let repository: AnnotationRepository;
  const ctx = () => ({ user: TEST_USER, now: new Date() });

  beforeAll(async () => {
    app = await createTestApp();
    repository = app.get(AnnotationRepository);
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    await resetDatabase(app);
  });

  it('inserts and reads back an annotation with its targets; the database assigns a uuidv7', async () => {
    const inserted = await repository.insert(undefined, aSpanAnnotation(), ctx());
    expect(inserted.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
    const found = await repository.findById(inserted.id);
    expect(found?.revision).toBe(1);
    expect(found?.annotation_target).toHaveLength(1);
    expect(found?.creator_id).toBe(TEST_USER);
  });

  it('replaces only when the revision matches, and bumps it', async () => {
    const inserted = await repository.insert(undefined, aSpanAnnotation(), ctx());
    const stale = await repository.transaction((db) =>
      repository.replace(inserted.id, 99, aSpanAnnotation({ status: 'accepted' }), ctx(), db),
    );
    expect(stale).toBeNull();
    const replaced = await repository.transaction((db) =>
      repository.replace(inserted.id, 1, aSpanAnnotation({ status: 'accepted', targets: [] }), ctx(), db),
    );
    expect(replaced?.revision).toBe(2);
    expect(replaced?.status).toBe('accepted');
    expect(replaced?.annotation_target).toEqual([]);
  });

  it('deletes with a tombstone, and only for the expected revision', async () => {
    const inserted = await repository.insert(undefined, aSpanAnnotation(), ctx());
    expect(await repository.transaction((db) => repository.deleteWithTombstone(inserted.id, 2, ctx(), db))).toBe(false);
    expect(await repository.transaction((db) => repository.deleteWithTombstone(inserted.id, 1, ctx(), db))).toBe(true);
    expect(await repository.findById(inserted.id)).toBeNull();
    expect(await repository.isTombstoned(inserted.id)).toBe(true);
  });

  it('lets the database reject what the API should never send (CHECK constraints)', async () => {
    await expect(repository.insert(undefined, aSpanAnnotation({ status: 'Not A Code' }), ctx())).rejects.toThrow();
  });
});
