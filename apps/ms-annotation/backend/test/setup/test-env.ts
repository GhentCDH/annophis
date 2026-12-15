import { inject } from 'vitest';

// Runs before each integration test file, before any app module is imported:
// ConfigModule.forRoot() validates process.env at import time.
process.env['NODE_ENV'] = 'test';
process.env['SERVICE_NAME'] = 'ms-annotation';
process.env['DATABASE_URL'] = inject('databaseUrl');
process.env['SERVICE_AUTH'] = 'on';
process.env['INTERNAL_JWT_SECRET'] = 'integration-test-secret';
process.env['SERVICE_API_KEYS'] = 'integration-test-key';
process.env['USER_URI_BASE'] = 'https://id.annophis.example/users/';
