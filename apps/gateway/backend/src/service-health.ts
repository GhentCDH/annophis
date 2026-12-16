import type { INestApplication } from '@nestjs/common';
import type { IncomingMessage, ServerResponse } from 'node:http';

import type { ServiceHealth, ServicesHealthResponse } from '@annophis/contracts';

import { services, serviceUrl } from './services';

/**
 * Healthy when every service answers `status: ok` and none reports `bus: false`. A missing `bus` means the service
 * does not use the bus, which is healthy.
 */
export const aggregateHealth = (all: ServiceHealth[]): ServicesHealthResponse => ({
  status: all.every((s) => s.status === 'ok' && s.bus !== false) ? 'ok' : 'degraded',
  services: all,
});

type Probe = { name: string; url: string; health: string; contract: boolean };

/**
 * A `contract` service must answer `{ status: 'ok' }` and its `bus` is passed on as reported;
 * for any other service a 2xx is enough.
 */
export const probe = async ({ name, url, health, contract }: Probe): Promise<ServiceHealth> => {
  try {
    const res = await fetch(`${url}${health}`, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (!contract) return { service: name, status: 'ok' };
    const body = (await res.json()) as { status?: string; bus?: boolean };
    return {
      service: name,
      status: body.status === 'ok' ? 'ok' : 'down',
      ...(typeof body.bus === 'boolean' ? { bus: body.bus } : {}),
    };
  } catch (e) {
    return { service: name, status: 'down', error: e instanceof Error ? e.message : String(e) };
  }
};

/**
 * GET /health/services: the gateway plus every service. 503 when anything is down or reports `bus: false`,
 * so compose and Nomad health checks see the whole stack, not just the gateway.
 */
export const mountServiceHealth = (app: INestApplication, port: number | string) => {
  app.use('/health/services', async (req: IncomingMessage, res: ServerResponse, next: (e?: unknown) => void) => {
    if (req.method !== 'GET') return next();
    const result = aggregateHealth(
      await Promise.all([
        probe({ name: 'gateway', url: `http://127.0.0.1:${port}`, health: '/health', contract: true }),
        ...services.map((s) => probe({ ...s, url: serviceUrl(s) })),
      ]),
    );
    res.statusCode = result.status === 'ok' ? 200 : 503;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(result));
  });
};
