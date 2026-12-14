import { z } from 'zod';

/** GET /health/services on the gateway: the whole stack's health. */
export const ServiceHealth = z.object({
  service: z.string().min(1),
  status: z.enum(['ok', 'down']),
  bus: z.boolean().optional(),
  error: z.string().optional(),
});
export type ServiceHealth = z.infer<typeof ServiceHealth>;

export const ServicesHealthResponse = z.object({
  status: z.enum(['ok', 'degraded']),
  services: z.array(ServiceHealth).min(1),
});
export type ServicesHealthResponse = z.infer<typeof ServicesHealthResponse>;
