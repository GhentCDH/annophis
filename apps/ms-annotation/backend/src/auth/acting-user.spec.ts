import { describe, expect, it } from 'vitest';

import { toActingUser } from './acting-user';

const env = {
  USER_URI_BASE: 'https://id.annophis.example/users/',
  SERVICE_CALLER_URI: 'urn:annophis:service:unknown',
  DEFAULT_USER_URI: 'urn:annophis:user:anonymous',
};

describe('toActingUser', () => {
  it('turns a gateway user into a user URI', () => {
    expect(toActingUser({ type: 'user', userId: '6f1c', roles: [] }, env)).toBe('https://id.annophis.example/users/6f1c');
  });

  it('escapes user ids that are not URI-safe', () => {
    expect(toActingUser({ type: 'user', userId: 'a b/c', roles: [] }, env)).toBe('https://id.annophis.example/users/a%20b%2Fc');
  });

  it('records a service caller as SERVICE_CALLER_URI', () => {
    expect(toActingUser({ type: 'service' }, env)).toBe('urn:annophis:service:unknown');
  });

  it('falls back to DEFAULT_USER_URI when there is no caller (SERVICE_AUTH=off)', () => {
    expect(toActingUser(undefined, env)).toBe('urn:annophis:user:anonymous');
  });
});
