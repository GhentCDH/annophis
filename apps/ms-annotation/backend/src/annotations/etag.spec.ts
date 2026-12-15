import { describe, expect, it } from 'vitest';

import { ProblemException } from '../common';

import { parseIfMatch, toEtag } from './etag';

const statusOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return (error as ProblemException).getStatus();
  }
  return undefined;
};

describe('ETag helpers', () => {
  it('formats and parses a strong ETag', () => {
    expect(toEtag(3)).toBe('"3"');
    expect(parseIfMatch('"3"')).toBe(3);
  });

  it('requires the header (428) and rejects garbage (400)', () => {
    expect(statusOf(() => parseIfMatch(undefined))).toBe(428);
    expect(statusOf(() => parseIfMatch('three'))).toBe(400);
  });

  it('never matches a weak ETag', () => {
    expect(parseIfMatch('W/"3"')).toBeNull();
  });
});
