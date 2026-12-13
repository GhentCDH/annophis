import { describe, expect, it } from 'vitest';

import type { AnnotationInput } from '@annophis/contracts';

import { checkLimits, type Limits } from './limits';

const limits: Limits = { bodyBytes: 100, targets: 2, selectorsPerTarget: 2, selectorBytes: 100, refs: 2 };
const selector = { type: 'TextPositionSelector', start: 0, end: 1 };
const target = { source: 'https://t.example/1', selectors: [selector] };
const span: AnnotationInput = {
  projectUri: 'https://p.example/1',
  layerUri: 'https://l.example/1',
  schemaUri: 'https://l.example/1/1',
  kind: 'span',
  status: 'suggested',
  body: { n: 'x' },
  targets: [target],
  refs: [],
};
/** A body that serializes to exactly `bytes` bytes: {"n":"xxx…"} is 8 bytes plus the string. */
const bodyOf = (bytes: number) => ({ n: 'x'.repeat(bytes - 8) });
const member = (n: number) => ({ role: 'member' as const, annotationId: `0199b0a0-0000-7000-8000-00000000000${n}` });

describe('checkLimits', () => {
  it('accepts values at the limits', () => {
    expect(JSON.stringify(bodyOf(100))).toHaveLength(100);
    const small = { type: 'X' }; // two of them stay under the 100-byte selector limit
    expect(checkLimits({ ...span, body: bodyOf(100), targets: [{ ...target, selectors: [small, small] }, target] }, limits)).toEqual([]);
  });

  it('refuses a body over its size limit', () => {
    expect(checkLimits({ ...span, body: bodyOf(101) }, limits)).toEqual([expect.objectContaining({ pointer: '/body', code: 'too-large' })]);
  });

  it('refuses too many targets', () => {
    expect(checkLimits({ ...span, targets: [target, target, target] }, limits)).toEqual([
      expect.objectContaining({ pointer: '/targets', code: 'too-many' }),
    ]);
  });

  it('refuses too many selectors on one target', () => {
    expect(checkLimits({ ...span, targets: [target, { ...target, selectors: [selector, selector, selector] }] }, limits)).toEqual([
      expect.objectContaining({ pointer: '/targets/1/selectors', code: 'too-many' }),
    ]);
  });

  it("refuses a target whose selectors are over their size limit", () => {
    const big = { type: 'TextQuoteSelector', exact: 'x'.repeat(100) };
    expect(checkLimits({ ...span, targets: [{ ...target, selectors: [big] }] }, limits)).toEqual([
      expect.objectContaining({ pointer: '/targets/0/selectors', code: 'too-large' }),
    ]);
  });

  it('refuses too many refs', () => {
    const chain: AnnotationInput = { ...span, kind: 'chain', targets: [], refs: [member(1), member(2), member(3)] };
    expect(checkLimits(chain, limits)).toEqual([expect.objectContaining({ pointer: '/refs', code: 'too-many' })]);
  });

  it('reports every violation, in field order', () => {
    const errors = checkLimits({ ...span, body: bodyOf(101), targets: [target, target, target] }, limits);
    expect(errors.map((e) => e.pointer)).toEqual(['/body', '/targets']);
  });
});
