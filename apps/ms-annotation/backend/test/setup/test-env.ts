import { inject } from 'vitest';

// Runs before each integration test file, before any app module is imported:
// ConfigModule.forRoot() validates process.env at import time.
process.env['NODE_ENV'] = 'test';
process.env['SERVICE_NAME'] = 'ms-annotation';
process.env['DATABASE_URL'] = inject('databaseUrl');
