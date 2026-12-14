import type { INestApplication } from '@nestjs/common';
import { request } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { services, serviceUrl } from './services';

/** Forwards one request to `target` (prefix already stripped from `req.url`) and streams the answer back. 502 when it is down. */
export const forward = (target: URL, name: string) => (req: IncomingMessage, res: ServerResponse) => {
  const upstream = request(
    {
      hostname: target.hostname,
      port: target.port,
      path: req.url,
      method: req.method,
      headers: { ...req.headers, host: target.host },
    },
    (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(res);
    },
  );
  upstream.on('error', (e) => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ statusCode: 502, message: `${name} is unreachable`, error: e.message }));
  });
  req.pipe(upstream);
};

/**
 * The gateway is the only entry point: `/<svc>/*` goes to that service with the prefix stripped,
 * e.g. `GET /ms-projects/projects` → `GET <ms-projects>/projects`.
 */
export const mountServiceProxy = (app: INestApplication) =>
  services.forEach((s) => app.use(`/${s.name}`, forward(new URL(serviceUrl(s)), s.name)));
