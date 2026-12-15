# service-kit

`AnnophisServiceModule.forRoot()` is the wiring every Annophis backend imports once. It provides:

- `GET /health` (public): `{ service, status: 'ok' }`
- `GET /hello` (`ServiceAuthGuard`): `{ service, caller }`
- `ServiceAuthGuard`, exported for domain controllers

The service name comes from `SERVICE_NAME` (or `forRoot({ service })`); startup fails without one.
The module does not use the message bus.

## Running unit tests

Run `nx test service-kit` to execute the unit tests via [Vitest](https://vitest.dev/).
