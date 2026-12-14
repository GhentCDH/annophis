const url = (name: string, port: number) =>
  process.env[`E2E_${name.toUpperCase().replace(/-/g, '_')}_URL`] ?? `http://localhost:${port}`;

/**
 * Base URLs of the NestJS services (service-kit: /health, /hello, API keys).
 * Override per service with E2E_<NAME>_URL (e.g. E2E_MS_PROJECTS_URL).
 */
const ports = {
  gateway: 6100,
  'ms-projects': 6101,
  'ms-annotation': 6103,
  'ml-adapter': 6120,
} as const;

export const services = Object.entries(ports).map(([name, port]) => ({ name, url: url(name, port) }));

/** The Go text service: read-only, no service-kit (no /health, no bus, no API key check). */
export const textService = { name: 'text-service', url: url('text-service', 6110) };

/** Every service the gateway reports on /health/services. */
export const stackServiceNames = [...services.map((s) => s.name), textService.name];

/** For calling a service directly (not through the gateway): a valid service API key. */
export const apiKeyHeaders = { 'X-Api-Key': process.env['E2E_API_KEY'] ?? 'dev-key-gateway' };
