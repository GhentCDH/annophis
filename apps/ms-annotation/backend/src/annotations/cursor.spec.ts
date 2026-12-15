import { describe, expect, it } from 'vitest';

import { decodeCursor, encodeCursor } from './cursor';

describe('cursor', () => {
  it('round-trips an id', () => {
    const id = '0199b0a0-0000-7000-8000-000000000001';
    expect(decodeCursor(encodeCursor(id))).toBe(id);
  });

  it('rejects anything that is not one of our cursors', () => {
    const invalidCursor = expect.objectContaining({ problem: expect.objectContaining({ type: 'invalid-cursor', status: 400 }) });
    expect(() => decodeCursor('not a cursor')).toThrowError(invalidCursor);
    expect(() => decodeCursor(Buffer.from('hello').toString('base64url'))).toThrowError(invalidCursor);
  });
});
