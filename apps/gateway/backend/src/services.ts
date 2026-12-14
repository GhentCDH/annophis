/** The services behind the gateway. Ports: see AGENTS.md (backends 61xx). */
export const services = [
  { name: 'ms-projects', port: 6101 },
  { name: 'ms-annotation', port: 6103 },
  { name: 'text-service-1', port: 6110 },
  { name: 'text-service-2', port: 6111 },
  { name: 'ml-adapter', port: 6120 },
] as const;

/**
 * Backend URL of a service: `ANNOPHIS_<NAME>_URL` (e.g. ANNOPHIS_MS_PROJECTS_URL, set by compose / Nomad),
 * else `http://localhost:<port>` for `pnpm dev`.
 */
export const serviceUrl = ({ name, port }: { name: string; port: number }) =>
  process.env[`ANNOPHIS_${name.toUpperCase().replace(/-/g, '_')}_URL`] ??
  `http://localhost:${port}`;
