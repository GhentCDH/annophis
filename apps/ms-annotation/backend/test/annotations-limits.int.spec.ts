import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { type Client, clientFor } from './support/client';
import { createTestApp } from './support/create-test-app';
import { resetDatabase } from './support/database';
import { aSpanAnnotation, TEXT_V3 } from './support/fixtures';

const target = (i: number) => ({ source: TEXT_V3, selectors: [{ type: 'TextPositionSelector', start: i, end: i + 1 }] });
/** A body that serializes to exactly `bytes` bytes: {"n":"xxx…"} is 8 bytes plus the string. */
const bodyOf = (bytes: number) => ({ n: 'x'.repeat(bytes - 8) });

describe('D34 limits', () => {
  let app: NestExpressApplication;
  let http: Client;

  beforeAll(async () => {
    app = await createTestApp();
    http = await clientFor(app);
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    await resetDatabase(app);
  });

  it('accepts 100 targets and refuses 101', async () => {
    await http().post('/annotations').send(aSpanAnnotation({ targets: Array.from({ length: 100 }, (_, i) => target(i)) })).expect(201);
    const res = await http()
      .post('/annotations')
      .send(aSpanAnnotation({ targets: Array.from({ length: 101 }, (_, i) => target(i)) }))
      .expect(422);
    expect(res.body).toMatchObject({
      type: 'urn:annophis:problem:validation-failed',
      errors: [expect.objectContaining({ pointer: '/targets', code: 'too-many' })],
    });
  });

  it('accepts a 64 KB body and refuses one byte more', async () => {
    await http().post('/annotations').send(aSpanAnnotation({ body: bodyOf(65_536) })).expect(201);
    const res = await http().post('/annotations').send(aSpanAnnotation({ body: bodyOf(65_537) })).expect(422);
    expect(res.body.errors).toEqual([expect.objectContaining({ pointer: '/body', code: 'too-large' })]);
  });

  it('checks the merged result of a PATCH', async () => {
    const created = await http().post('/annotations').send(aSpanAnnotation()).expect(201);
    const res = await http()
      .patch(`/annotations/${created.body.id}`)
      .set('If-Match', '"1"')
      .set('Content-Type', 'application/merge-patch+json')
      .send(JSON.stringify({ body: bodyOf(70_000) }))
      .expect(422);
    expect(res.body.errors).toEqual([expect.objectContaining({ pointer: '/body' })]);
  });

  it('refuses a request over MAX_REQUEST_BYTES with a 413 problem', async () => {
    const res = await http()
      .post('/annotations')
      .send(aSpanAnnotation({ body: { n: 'x'.repeat(11 * 1024 * 1024) } }))
      .expect(413);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body).toMatchObject({ status: 413, title: 'Content Too Large' });
  });
});
