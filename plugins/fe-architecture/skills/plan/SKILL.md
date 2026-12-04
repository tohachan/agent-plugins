---
name: plan
description: Plan an agreed frontend change against public contracts, ownership, compatibility and the consumer's verification paths.
---

# Map agreed outcomes to implementation and proof

Locate the nearest `frontend-architecture.json` from the affected code toward the repository root. Read its `modules`, `settings`, `checks` and `commands`. Apply guidance for enabled modules and resolve actual paths and commands in the consumer checkout. When a module is absent, leave that integration out. Without a profile, use established repository conventions and identify which project-specific rules you could verify.

This is an optional `workflow` procedure. When the profile omits `workflow`, follow the user's ordinary request directly. Apply the procedure below only when the user explicitly requests this deliverable or invokes this skill. Keep other workflow stages and their artifacts opt-in.

Locate the accepted specification in the user-named source or the active profile’s `settings.workflow.artifactLocation`. In directory mode save the implementation plan beside the spec and refer to its requirements. Conversational mode returns the plan to the user. In a fresh session, request missing acceptance choices if the conversation is the only source.

Use accepted outcomes from the request, issue or specification and the `workflow` conventions where enabled. Trace one current path before proposing a design. For example, with `routes`, start at the registry, follow the page and the owning action or feature, and identify the entry points it consumes.

- For each outcome, give concrete files or public interfaces, the responsible layer or module and the change it owns. Read applicable slice guides and standing rules. Identify existing callers, persisted records and in-flight data affected by a contract change. Name the compatibility case to exercise before implementation.
- With `api`, trace contract and local implementation together. With `codegen`, include generator inputs and outputs. With localized `ssr`, plan for initial HTML and subsequent client navigation. With route splitting, preserve chunk boundaries. Use the production build to compare the cost of a substantial optional interaction before deciding to load it on demand.
- Explain consequential trade-offs, resolve design unknowns where repository evidence allows, and order work by real dependencies. Pair each acceptance scenario with the smallest check that can disprove it. Include a data model or contract sketch when it resolves a decision.

Deliver the plan in the requested artifact or response with unresolved decisions identified. Use consumer commands and examples for enabled modules.
