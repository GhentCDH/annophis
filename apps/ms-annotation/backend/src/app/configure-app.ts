import type { NestExpressApplication } from '@nestjs/platform-express';

/** Settings shared by main.ts and the tests, so tests run against the real setup. */
export const configureApp = (app: NestExpressApplication): NestExpressApplication => {
  // JSON bodies, including JSON Merge Patch (RFC 7396) for PATCH.
  app.useBodyParser('json', { type: ['application/json', 'application/merge-patch+json'], limit: '2mb' });
  app.enableShutdownHooks();
  return app;
};
