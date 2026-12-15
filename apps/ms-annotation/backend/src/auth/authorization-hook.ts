import { Injectable } from '@nestjs/common';

import type { Annotation } from '@annophis/contracts';

/** Limits a list query to what the user may see; null means no restriction. */
export type ListScope = {
  projectUris: string[];
};

/**
 * Pluggable access control (D5, open point O1). The storage service calls this hook;
 * which implementation is bound to AUTHORIZATION_HOOK is decided later.
 * Implementations throw a ProblemException (403) to deny.
 */
export type AuthorizationHook = {
  assertCanRead(user: string, annotation: Annotation): Promise<void>;
  assertCanWrite(user: string, projectUri: string): Promise<void>;
  listScope(user: string): Promise<ListScope | null>;
};

export const AUTHORIZATION_HOOK = Symbol('AUTHORIZATION_HOOK');

/** Placeholder until O1 is decided: everyone may do everything. */
@Injectable()
export class AllowAllAuthorizationHook implements AuthorizationHook {
  assertCanRead(): Promise<void> {
    return Promise.resolve();
  }

  assertCanWrite(): Promise<void> {
    return Promise.resolve();
  }

  listScope(): Promise<ListScope | null> {
    return Promise.resolve(null);
  }
}
