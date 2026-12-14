/** Backend base URLs of every service; override per service with E2E_<NAME>_URL (e.g. E2E_MS_PROJECTS_URL). */
const ports = {
  gateway: 6100,
  'ms-projects': 6101,
  'ms-annotation': 6103,
  'text-service-1': 6110,
  'text-service-2': 6111,
  'ml-adapter': 6120,
} as const;

export const services = Object.entries(ports).map(([name, port]) => ({
  name,
  url:
    process.env[`E2E_${name.toUpperCase().replace(/-/g, '_')}_URL`] ??
    `http://localhost:${port}`,
}));

/** For calling a service directly (not through the gateway): a valid service API key. */
export const apiKeyHeaders = { 'X-Api-Key': process.env['E2E_API_KEY'] ?? 'dev-key-gateway' };
