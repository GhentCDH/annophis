import { describe, expect, it } from 'vitest';

import { canonicalRefs } from './ref';

const A = '0199b0a0-0000-7000-8000-00000000000a';
const B = '0199b0a0-0000-7000-8000-00000000000b';
const C = '0199b0a0-0000-7000-8000-00000000000c';

describe('canonicalRefs', () => {
  it('orders from, to, then members as given', () => {
    expect(
      canonicalRefs([
        { role: 'member', annotationId: C },
        { role: 'to', annotationId: B },
        { role: 'member', annotationId: A },
        { role: 'from', annotationId: A },
      ]),
    ).toEqual([
      { role: 'from', annotationId: A },
      { role: 'to', annotationId: B },
      { role: 'member', annotationId: C },
      { role: 'member', annotationId: A },
    ]);
  });
});
