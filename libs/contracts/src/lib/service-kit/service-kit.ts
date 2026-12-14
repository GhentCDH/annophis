import { z } from 'zod';

/**
 * Endpoints every Annophis backend exposes through `AnnophisServiceModule` (@annophis/service-kit).
 * Folder convention: one folder per service under libs/contracts/src/lib/<svc>/; this one is shared by all.
 */

/** GET /health. */
export const HealthResponse = z.object({
  service: z.string().min(1),
  status: z.literal('ok'),
  /** Only a service that uses the message bus reports it. */
  bus: z.boolean().optional(),
});
export type HealthResponse = z.infer<typeof HealthResponse>;

/** GET /hello: the skeleton's sample domain route. */
export const HelloResponse = z.object({
  service: z.string().min(1),
});
export type HelloResponse = z.infer<typeof HelloResponse>;
