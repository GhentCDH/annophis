import type { INestApplication } from '@nestjs/common';
import type { IncomingMessage, ServerResponse } from 'node:http';

import type { ServiceHealth, ServicesHealthResponse } from '@annophis/contracts';

import { services, serviceUrl } from './services';

/** Healthy only when every service is up, and every service that uses the bus is connected to it. */
export const aggregateHealth = (all: ServiceHealth[]): ServicesHealthResponse => ({
  status: all.every((s) => s.status === 'ok' && s.bus !== false) ? 'ok' : 'degraded',
  services: all,
});

type Probe = { name: string; url: string; health: string; bus: boolean };

/**
 * A bus service must answer `{ status: 'ok', bus }` (service-kit's /health); for any other service a 2xx is enough.
 * A bus service that does not report `bus` counts as off the bus.
 */
export const probe = async ({ name, url, health, bus }: Probe): Promise<ServiceHealth> => {
  try {
    const res = await fetch(`${url}${health}`, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (!bus) return { service: name, status: 'ok' };
    const body = (await res.json()) as { status?: string; bus?: boolean };
    return { service: name, status: body.status === 'ok' ? 'ok' : 'down', bus: body.bus === true };
  } catch (e) {
    return { service: name, status: 'down', error: e instanceof Error ? e.message : String(e) };
  }
};

/**
 * GET /health/services: the gateway plus every service. 503 when anything is down or off the bus,
 * so compose and Nomad health checks see the whole stack, not just the gateway.
 */
export const mountServiceHealth = (app: INestApplication, port: number | string) => {
  app.use('/health/services', async (req: IncomingMessage, res: ServerResponse, next: (e?: unknown) => void) => {
    if (req.method !== 'GET') return next();
    const result = aggregateHealth(
      await Promise.all([
        probe({ name: 'gateway', url: `http://127.0.0.1:${port}`, health: '/health', bus: true }),
        ...services.map((s) => probe({ ...s, url: serviceUrl(s) })),
      ]),
    );
    res.statusCode = result.status === 'ok' ? 200 : 503;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(result));
  });
};
