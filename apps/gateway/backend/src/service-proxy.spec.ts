import { createServer } from 'node:http';
import type { AddressInfo, Server } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { forward } from './service-proxy';

const listen = (server: Server) =>
  new Promise<URL>((ok) => server.listen(0, '127.0.0.1', () => ok(new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}`))));

describe('forward', () => {
  // the "service": echoes method, path, body and the API key it got
  const service = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      res.writeHead(201, { 'content-type': 'application/json', 'x-from': 'service' });
      res.end(
        JSON.stringify({
          method: req.method,
          url: req.url,
          body,
          key: req.headers['x-api-key'],
          token: req.headers['x-internal-token'] ?? null,
        }),
      );
    });
  });
  let gateway: Server;
  let gatewayUrl: URL;

  beforeAll(async () => {
    const serviceUrl = await listen(service);
    gateway = createServer(forward(serviceUrl, 'svc', 'gateway-key'));
    gatewayUrl = await listen(gateway);
  });
  afterAll(() => {
    service.close();
    gateway.close();
  });

  it('streams method, path, body, status and headers through', async () => {
    const res = await fetch(new URL('/projects?limit=5', gatewayUrl), { method: 'POST', body: '{"name":"p"}' });
    expect(res.status).toBe(201);
    expect(res.headers.get('x-from')).toBe('service');
    expect(await res.json()).toEqual({
      method: 'POST',
      url: '/projects?limit=5',
      body: '{"name":"p"}',
      key: 'gateway-key',
      token: null,
    });
  });

  it("replaces a client's own API key with the gateway's", async () => {
    const res = await fetch(new URL('/x', gatewayUrl), { headers: { 'x-api-key': 'stolen' } });
    expect(await res.json()).toMatchObject({ key: 'gateway-key' });
  });

  it("drops a client's own internal token", async () => {
    const res = await fetch(new URL('/x', gatewayUrl), { headers: { 'x-internal-token': 'forged' } });
    expect(await res.json()).toMatchObject({ token: null });
  });

  it('answers 502 with a problem document when the service is down', async () => {
    const down = createServer(forward(new URL('http://127.0.0.1:1'), 'svc', 'k'));
    const url = await listen(down);
    const res = await fetch(new URL('/x', url));
    expect(res.status).toBe(502);
    expect(res.headers.get('content-type')).toBe('application/problem+json');
    expect(await res.json()).toMatchObject({ status: 502, title: 'Bad Gateway' });
    down.close();
  });
});
