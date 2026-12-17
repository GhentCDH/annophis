# Annophis architecture docs

How the phase-0 skeleton fits together. Diagrams are [Mermaid](https://mermaid.js.org/), which GitHub renders inline.

| Doc | What it explains |
|---|---|
| [architecture.md](architecture.md) | The big picture: services, gateway, infra, repo layout |
| [admin-gateway.md](admin-gateway.md) | The single admin UI: login, merged sidebar, proxy to services |
| [events.md](events.md) | The opt-in message bus and the `libs/events` toolbox |
| [auth.md](auth.md) | Who may call what: admin sessions and service-to-service auth |
| [release-to-prod.md](release-to-prod.md) | From git tag to Nomad: images, environments, secrets, migrations, rollback (proposal) |

## Services and libraries

One folder per service or library, named after it. Inside: the design, the decision log, `plans/` and `archive/`, as far as they exist.

| Folder | What it holds |
|---|---|
| [ms-annotation-storage/](ms-annotation-storage/annotation-storage-design.md) | Annotation storage service: design, [decision log](ms-annotation-storage/decision-log.md), [plans](ms-annotation-storage/plans/2026-10-05-annotation-storage-roadmap.md). The app is still `apps/ms-annotation` until the proposed rename |
| [ms-annotation-layer/](ms-annotation-layer/layer-schema-model.md) | Schema service for annotation layers: layer definitions and generated schemas (proposal, [#32](https://github.com/GhentCDH/annophis/issues/32)) |
| [cloudevents/](cloudevents/plans/2026-12-15-cloudevents-library.md) | `libs/cloudevents`: CloudEvents on the bus (proposal, [#28](https://github.com/GhentCDH/annophis/issues/28)) |
| [ideas/](ideas/) | Directions that aren't a service yet: [history](ideas/history-service.md), [jobs](ideas/jobs-service.md), [thesaurus](ideas/thesaurus-service.md) |
| [reference/](reference/) | Background we don't decide: [INCEpTION and UIMA schemas](reference/inception-uima-schema.md), [text offsets](reference/text-offsets.md) |

Working on the code? Start with [AGENTS.md](../AGENTS.md): rules, ports, commands and skills.
