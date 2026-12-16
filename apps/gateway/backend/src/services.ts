/**
 * The services behind the gateway. Ports: see AGENTS.md (backends 61xx).
 * `health`: the path that answers 200 when the service works. `contract`: whether that path answers the platform
 * health contract (`HealthResponse`: `{ service, status, bus? }`); the Go text service only answers 2xx.
 */
export const services = [
  { name: 'ms-projects', port: 6101, health: '/health', contract: true },
  { name: 'ms-annotation', port: 6103, health: '/health', contract: true },
  { name: 'text-service', port: 6110, health: '/texts', contract: false },
  { name: 'ml-adapter', port: 6120, health: '/health', contract: true },
] as const;

export type Service = (typeof services)[number];

/**
 * Backend URL of a service: `ANNOPHIS_<NAME>_URL` (e.g. ANNOPHIS_MS_PROJECTS_URL, set by compose / Nomad),
 * else `http://localhost:<port>` for `pnpm dev`.
 */
export const serviceUrl = ({ name, port }: { name: string; port: number }) =>
  process.env[`ANNOPHIS_${name.toUpperCase().replace(/-/g, '_')}_URL`] ??
  `http://localhost:${port}`;
