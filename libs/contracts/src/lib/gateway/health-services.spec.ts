import { describe, expect, it } from 'vitest';

import { ServicesHealthResponse } from './health-services';

describe('ServicesHealthResponse', () => {
  it.each([
    ['a healthy stack', { status: 'ok', services: [{ service: 'ms-projects', status: 'ok', bus: true }] }],
    ['a degraded stack', { status: 'degraded', services: [{ service: 'ms-annotation', status: 'down', error: 'fetch failed' }] }],
  ])('parses %s', (_, payload) => {
    expect(ServicesHealthResponse.safeParse(payload).success).toBe(true);
  });

  it('rejects an empty service list', () => {
    expect(ServicesHealthResponse.safeParse({ status: 'ok', services: [] }).success).toBe(false);
  });
});
