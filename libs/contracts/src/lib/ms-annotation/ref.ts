import { z } from 'zod';

export const refRoles = ['from', 'to', 'member'] as const;
export type RefRole = (typeof refRoles)[number];

/** A reference from a relation (from/to) or a chain (member) to another annotation of the same project. */
export const refSchema = z.strictObject({
  role: z.enum(refRoles),
  annotationId: z.uuid(),
});
export type Ref = z.output<typeof refSchema>;

const RANK: Record<RefRole, number> = { from: 0, to: 1, member: 2 };

/** One order for comparing and returning refs: `from`, `to`, then the members in their given (chain) order. */
export const canonicalRefs = (refs: Ref[]): Ref[] =>
  refs
    .map((ref, index) => ({ ref, index }))
    .sort((a, b) => RANK[a.ref.role] - RANK[b.ref.role] || a.index - b.index)
    .map(({ ref }) => ref);
