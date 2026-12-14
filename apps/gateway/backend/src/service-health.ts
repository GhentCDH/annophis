import type { INestApplication } from '@nestjs/common';
import type { IncomingMessage, ServerResponse } from 'node:http';

import type { ServiceHealth, ServicesHealthResponse } from '@annophis/contracts';

import { services, serviceUrl } from './services';

/** Healthy only when every service answers `status: ok` and is connected to the bus. */
export const aggregateHealth = (all: ServiceHealth[]): ServicesHealthResponse => ({
  status: all.every((s) => s.status === 'ok' && s.bus === true) ? 'ok' : 'degraded',
  services: all,
});

const probe = async (url: string, service: string): Promise<ServiceHealth> => {
  try {
    const res = await fetch(`${url}/health`, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const health = (await res.json()) as { status?: string; bus?: boolean };
    return { service, status: health.status === 'ok' ? 'ok' : 'down', bus: health.bus };
  } catch (e) {
    return { service, status: 'down', error: e instanceof Error ? e.message : String(e) };
  }
};

/**
 * GET /health/services: the gateway plus every service's /health. 503 when anything is down or off the bus,
 * so compose and Nomad health checks see the whole stack, not just the gateway.
 */
export const mountServiceHealth = (app: INestApplication, port: number | string) => {
  app.use('/health/services', async (req: IncomingMessage, res: ServerResponse, next: (e?: unknown) => void) => {
    if (req.method !== 'GET') return next();
    const result = aggregateHealth(
      await Promise.all([
        probe(`http://127.0.0.1:${port}`, 'gateway'),
        ...services.map((s) => probe(serviceUrl(s), s.name)),
      ]),
    );
    res.statusCode = result.status === 'ok' ? 200 : 503;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(result));
  });
};
