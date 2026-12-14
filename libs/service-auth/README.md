# service-auth

Service auth: `ServiceAuthGuard` accepts an `X-Api-Key` (service to service) or the gateway's `X-Internal-Token` (a user), and `@Public()` skips it. `signInternalToken` / `verifyInternalToken` make and check that token. Run `nx test service-auth` for the unit tests.
