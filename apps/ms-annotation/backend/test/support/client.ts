import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type TestAgent from 'supertest/lib/agent';

import { signInternalToken } from '@annophis/service-auth';

export const TEST_API_KEY = 'integration-test-key';

/** An internal token as the gateway would mint it for user `sub` (valid for an hour). */
export const tokenFor = (sub: string): Promise<string> =>
  signInternalToken({ id: sub, roles: [] }, 'ms-annotation', process.env['INTERNAL_JWT_SECRET'] ?? '', '1h');

export type Client = () => TestAgent;

/** A supertest agent that sends the token of `sub` with every request. */
export const clientFor = async (app: INestApplication, sub = 'test'): Promise<Client> => {
  const agent = request.agent(app.getHttpServer()).set('X-Internal-Token', await tokenFor(sub));
  return () => agent;
};
