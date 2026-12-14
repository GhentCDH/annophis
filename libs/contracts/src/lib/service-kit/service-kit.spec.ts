import { describe, expect, it } from 'vitest';

import { HealthResponse, HelloResponse } from './service-kit';

describe('HealthResponse', () => {
  it('parses a healthy service', () => {
    expect(HealthResponse.parse({ service: 'ms-projects', status: 'ok', bus: true }).bus).toBe(true);
  });

  it.each([
    ['no service', { status: 'ok', bus: true }],
    ['a non-ok status', { service: 'x', status: 'down', bus: true }],
  ])('rejects %s', (_, payload) => {
    expect(HealthResponse.safeParse(payload).success).toBe(false);
  });
});

describe('HelloResponse', () => {
  it('parses a hello', () => {
    expect(HelloResponse.safeParse({ sent: true, service: 'ms-projects' }).success).toBe(true);
  });

  it('rejects a hello without a service', () => {
    expect(HelloResponse.safeParse({ sent: true }).success).toBe(false);
  });
});
