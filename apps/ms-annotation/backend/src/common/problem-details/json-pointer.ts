/** Turns a validation path like ['body', 'role'] into an RFC 6901 JSON pointer ('/body/role'). */
export const toJsonPointer = (path: ReadonlyArray<PropertyKey>): string =>
  path.map((segment) => '/' + String(segment).replace(/~/g, '~0').replace(/\//g, '~1')).join('');
