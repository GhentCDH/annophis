import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { aggregateHealth, probe } from './service-health';

describe('aggregateHealth', () => {
  it.each`
    services                                                                                          | status
    ${[{ service: 'a', status: 'ok', bus: true }, { service: 'b', status: 'ok', bus: true }]}        | ${'ok'}
    ${[{ service: 'a', status: 'ok', bus: true }, { service: 'b', status: 'down', error: 'refused' }]} | ${'degraded'}
    ${[{ service: 'a', status: 'ok' }]}                                                                | ${'ok'}
    ${[{ service: 'a', status: 'ok', bus: false }]}                                                   | ${'degraded'}
    ${[{ service: 'a', status: 'ok', bus: true }, { service: 'texts', status: 'ok' }]}               | ${'ok'}
  `('$status', ({ services, status }) => {
    expect(aggregateHealth(services).status).toBe(status);
  });
});

describe('probe', () => {
  // /health like service-kit, /texts like the Go text service, /broken answers 500
  const server = createServer((req, res) => {
    if (req.url === '/broken') {
      res.writeHead(500).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    const body = { '/health': '{"status":"ok"}', '/health-bus': '{"status":"ok","bus":false}' }[req.url ?? ''];
    res.end(body ?? '{"urns":[]}');
  });
  let url: string;
  beforeAll(() => new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => {
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    ok();
  })));
  afterAll(() => server.close());

  it('reads the status of a service without a bus', async () => {
    expect(await probe({ name: 's', url, health: '/health', contract: true })).toEqual({ service: 's', status: 'ok' });
  });

  it('passes on the bus a service reports', async () => {
    expect(await probe({ name: 's', url, health: '/health-bus', contract: true })).toEqual({
      service: 's',
      status: 'ok',
      bus: false,
    });
  });

  it('is down when a contract service answers without status ok', async () => {
    expect(await probe({ name: 's', url, health: '/texts', contract: true })).toMatchObject({ status: 'down' });
  });

  it('only needs a 2xx from a service without the contract', async () => {
    expect(await probe({ name: 't', url, health: '/texts', contract: false })).toEqual({ service: 't', status: 'ok' });
  });

  it('is down on an error status', async () => {
    expect(await probe({ name: 't', url, health: '/broken', contract: false })).toMatchObject({
      status: 'down',
      error: 'HTTP 500',
    });
  });
});
