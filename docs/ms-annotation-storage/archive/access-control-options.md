# Access Control — Options for Discussion

**Status:** Archived 2026-12-17. Partly overtaken by the code: only the gateway talks to
Keycloak and passes services a short-lived internal token ([auth.md](../../auth.md)). Project
roles and per-project permissions are still open (D5, O1). **Last updated:** 2026-09-28
**Related:** [decision-log.md](../decision-log.md) (D5) ·
[annotation-storage-design.md](../annotation-storage-design.md)

## What we need

- Users log in to the platform. Based on their **role**, they can:
  - create or use text collections
  - create or take part in projects
  - view, create or review annotations
- Roles apply **per project**. The same person can be a curator in one project and an
  annotator in another.
- A likely rule, as in INCEpTION: annotators see only their own annotations until
  curation; curators see everything in the project.
- **Constraint:** we're a research institute with few people. No complex patterns or
  infrastructure we can't maintain.
- **Wish:** implement access control in one place, not again in every service.

## Why a gateway alone isn't enough

A gateway in front of the services is a good place for **authentication** (checking the
login token). It can't make every **authorization** decision:

| Request | Why the gateway can't decide |
|---|---|
| `POST /annotations` | The project is in the JSON body. The gateway would have to parse bodies, which is unusual, fragile and slow. |
| `PUT` / `PATCH` / `DELETE /annotations/{id}` | The request doesn't say which project the annotation belongs to. The gateway would have to load it, which couples it to the store's data. |
| `GET /annotations?…` and search | Results must be **filtered** per user. Filtering a response afterwards breaks pagination (page 1 comes back with 3 of 20 hits) and leaks information through facet counts ("42 PERSON entities"). The filter has to be part of the query. |
| Calls between services | Internal calls that skip the gateway would be unprotected. |

**Conclusion.** We can keep the **rules** in one place, but each service has to **apply**
them. The aim is to make applying them trivial: one shared library, a few lines per
endpoint.

## Option A — Central policy engine

```
 user ──▶ Gateway ──────────────▶ services
          • authentication          • check JWT (shared middleware)
          • coarse route checks     • ask the engine: "can U do A on R?"
                │                   • for search: get a filter from the engine
                ▼                     and add it to the query
        Policy engine (Cerbos / OPA / OpenFGA)
        rules + project memberships & roles
```

- Rules are written once, as policy files (Cerbos: YAML; OPA: Rego).
- Services ask "allowed?" for single objects, and ask for a **query filter** for search.
  Cerbos `PlanResources` and OPA partial evaluation both do this.
- A project/membership service feeds memberships to the engine.
- **Pros:** very flexible, and handles conditional rules ("curators may only review
  layer X", "access expires when the project ends").
- **Cons:** an extra component to run and learn. This is probably **more than we need**
  right now.

## Option B — Roles and permissions in a config file, plus a shared library

```yaml
# access.yaml, shared by all services
roles:
  platform-admin:  ["*"]
  project-manager: [project:read, project:update, member:manage,
                    collection:read, annotation:read-all, annotation:review,
                    annotation:create, annotation:update-any, annotation:delete-any]
  curator:         [project:read, collection:read, annotation:read-all,
                    annotation:review, annotation:create, annotation:update-any]
  annotator:       [project:read, collection:read, annotation:read-own,
                    annotation:create, annotation:update-own, annotation:delete-own]
  viewer:          [project:read, annotation:read-curated]
```

- **Platform roles** such as `platform-admin` come from the login provider (e.g.
  Keycloak), as a claim in the JWT.
- **Project roles** are stored in a project service table,
  `memberships(user, project, role)`, and looked up with a short cache (about 60 seconds).
- The shared library has three functions:

```ts
const user = authenticate(request);                 // verify JWT → user + platform roles
require(user, projectUri, 'annotation:create');     // 403 if not allowed
const where = annotationVisibility(user, projectUri); // list/search filter
```

```ts
function annotationVisibility(user, projectUri) {
  const perms = permissionsFor(user, projectUri);
  if (perms.has('annotation:read-all'))     return sql`project_uri = ${projectUri}`;
  if (perms.has('annotation:read-own'))     return sql`project_uri = ${projectUri} AND creator_id = ${user.id}`;
  if (perms.has('annotation:read-curated')) return sql`project_uri = ${projectUri} AND status = 'curated'`;
  throw new Forbidden();
}
```

**Example requests**

- **An annotator creates an annotation in project 1.** The service checks
  `annotation:create`, which annotators have, so it's saved.
- **An annotator searches for PERSON entities.** The filter becomes
  `project_uri = … AND creator_id = u42`, so facet counts include only their own
  annotations.
- **An annotator edits someone else's annotation.** They have only `update-own`, not
  `update-any`, so the request gets a `403`.

**Pros:** simple. Adding a role or changing a permission is a config change.
**Cons:** the library must exist in every language we use. Each conditional rule needs
code.

## Option C — Project-scoped permissions in the JWT (leading candidate)

This is a variant of B that needs no membership lookup. The login provider puts the
user's project permissions, or roles, into the token.

**Full permissions in the token:**

```json
{
  "sub": "u42",
  "exp": 1790000000,
  "perms": [
    "https://example.com/projects/project1#annotation:write",
    "https://example.com/projects/project1#annotation:read",
    "https://example.com/projects/project2#annotation:read"
  ]
}
```

**Or, more compact, roles in the token**, with the permissions mapped from `access.yaml`
as in option B:

```json
{ "sub": "u42", "projects": { "https://example.com/projects/project1": "curator" } }
```

**How services use it** (shared library, about 20 lines):

```ts
can(token, annotation.project_uri, 'annotation:write')   // PUT/PATCH/DELETE after load; POST from body
readableProjects(token)   →   WHERE project_uri = ANY($1)   // list/search filter
```

- The **gateway** only checks that the token is valid (signature and expiry), or is
  skipped and the library does that.
- The **service** does the permission check. It's cheap because the service has already
  loaded the annotation.
- No call to a membership service: everything is in the token.

**Watch out for**

- **Token size.** Permissions multiplied by projects adds up, and HTTP header limits are
  often around 8 KB. Roles in the token are much smaller.
- **Stale permissions.** A revoked permission stays valid until the token expires. Use
  short-lived access tokens (5–15 minutes) with refresh tokens.
- `project_uri` must be a top-level property of each annotation, **never part of the
  body**.

## Comparison

| | A: Policy engine | B: Config + membership lookup | C: Permissions/roles in JWT |
|---|---|---|---|
| Extra infrastructure | policy engine service | none (uses the project service) | none (uses Keycloak) |
| Where rules live | policy files | `access.yaml` | `access.yaml` or the login provider |
| Handles conditional rules | yes | in code | in code |
| Runtime lookups | the engine | membership service (cached) | none |
| Permission changes apply | immediately | within the cache time | when the token refreshes |
| Complexity for a small team | high | low | lowest |

## What the storage service expects, whatever we choose

The storage design includes a **pluggable auth hook**:

- **Input:** the authenticated user context (the verified JWT), plus either the loaded
  annotation (single-object actions) or the list filters (list requests).
- **Output:** allow or deny, or a filter for list queries.
- Every annotation has `project_uri` and `creator_id`, which options A, B and C all need.

## Questions for colleagues

1. Is the role set (platform admin, project manager, curator, annotator, viewer)
   complete? Are there roles for text collections that are separate from project roles?
2. Should annotators really see only their own annotations until curation? What should
   viewers see?
3. Do we already run Keycloak or another login provider? Can it put project roles into
   tokens?
4. Is it acceptable for a permission change to take effect only after a token refresh
   (up to about 15 minutes)?
5. Which languages will the services be written in, and so which languages does the
   shared library need?
6. Are there conditional rules on the horizon (per layer, time-limited, public
   publication) that would justify a policy engine (option A)?
