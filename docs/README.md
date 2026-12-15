# Annophis architecture docs

How the phase-0 skeleton fits together. Diagrams are [Mermaid](https://mermaid.js.org/), which GitHub renders inline.

| Doc | What it explains |
|---|---|
| [architecture.md](architecture.md) | The big picture: services, gateway, infra, repo layout |
| [admin-gateway.md](admin-gateway.md) | The single admin UI: login, merged sidebar, proxy to services |
| [events.md](events.md) | The opt-in message bus and the `libs/events` toolbox |
| [auth.md](auth.md) | Who may call what: admin sessions and service-to-service auth |
| [release-to-prod.md](release-to-prod.md) | From git tag to Nomad: images, environments, secrets, migrations, rollback (proposal) |
| [annotation-storage/](annotation-storage/annotation-storage-design.md) | Annotation storage service (`ms-annotation`): design, decision log and plans |

Working on the code? Start with [AGENTS.md](../AGENTS.md): rules, ports, commands and skills.
