import type { INestApplication } from '@nestjs/common';
import { request } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { API_KEY_HEADER, INTERNAL_TOKEN_HEADER } from '@annophis/service-auth';

import { services, serviceUrl } from './services';

/**
 * Forwards one request to `target` (prefix already stripped from `req.url`) and streams the answer back. 502 (a problem
 * document) when it is down. `X-Api-Key` is always the gateway's own key, and a client's `X-Internal-Token` is
 * dropped: only the gateway issues credentials to the services.
 */
export const forward = (target: URL, name: string, apiKey: string) => (req: IncomingMessage, res: ServerResponse) => {
  const headers = { ...req.headers };
  delete headers[INTERNAL_TOKEN_HEADER];
  const upstream = request(
    {
      hostname: target.hostname,
      port: target.port,
      path: req.url,
      method: req.method,
      headers: { ...headers, host: target.host, [API_KEY_HEADER]: apiKey },
    },
    (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(res);
    },
  );
  upstream.on('error', (e) => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/problem+json' });
    res.end(
      JSON.stringify({ type: 'about:blank', title: 'Bad Gateway', status: 502, detail: `${name} is unreachable: ${e.message}` }),
    );
  });
  req.pipe(upstream);
};

/**
 * The gateway is the only entry point: `/<svc>/*` goes to that service with the prefix stripped,
 * e.g. `GET /ms-projects/projects` → `GET <ms-projects>/projects`.
 */
export const mountServiceProxy = (app: INestApplication) => {
  const apiKey = process.env['SERVICE_API_KEY'];
  if (!apiKey) throw new Error('gateway: set SERVICE_API_KEY (the key it sends to the services)');
  services.forEach((s) => app.use(`/${s.name}`, forward(new URL(serviceUrl(s)), s.name, apiKey)));
};
