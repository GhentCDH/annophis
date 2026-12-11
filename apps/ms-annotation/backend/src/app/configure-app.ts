import type { NestExpressApplication } from '@nestjs/platform-express';

import { setupOpenApi } from './openapi';

/** Settings shared by main.ts and the tests, so tests run against the real setup. */
export const configureApp = (app: NestExpressApplication): NestExpressApplication => {
  // JSON bodies, including JSON Merge Patch (RFC 7396) for PATCH.
  app.useBodyParser('json', { type: ['application/json', 'application/merge-patch+json'], limit: '2mb' });
  app.enableShutdownHooks();
  // Before app.init(): routes added later end up behind Nest's not-found handler.
  setupOpenApi(app);
  return app;
};
