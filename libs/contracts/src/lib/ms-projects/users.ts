import { z } from 'zod';

import { page } from '../common';

/** ms-projects: `/users`. */

export const User = z.object({
  id: z.uuid(),
  email: z.email().nullable(),
  displayName: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type User = z.infer<typeof User>;
export const UserPage = page(User);
export type UserPage = z.infer<typeof UserPage>;

/** POST /users */
export const CreateUser = z.strictObject({
  email: z.email().nullable().optional(),
  displayName: z.string().trim().min(1).nullable().optional(),
});
export type CreateUser = z.infer<typeof CreateUser>;

/** PATCH /users/:id */
export const UpdateUser = CreateUser.partial();
export type UpdateUser = z.infer<typeof UpdateUser>;
