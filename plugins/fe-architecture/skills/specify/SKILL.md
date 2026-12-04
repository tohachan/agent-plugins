---
name: specify
description: Turn a frontend feature request into a bounded specification with stable requirements and observable acceptance scenarios.
---

# Specify the requested change

Locate the nearest `frontend-architecture.json` from the affected code toward the repository root. Read its `modules`, `settings`, `checks` and `commands`. Apply guidance for enabled modules and resolve actual paths and commands in the consumer checkout. When a module is absent, leave that integration out. Without a profile, use established repository conventions and identify which project-specific rules you could verify.

This is an optional `workflow` procedure. When the profile omits `workflow`, follow the user's ordinary request directly. Apply the procedure below only when the user explicitly requests this deliverable or invokes this skill. Keep other workflow stages and their artifacts opt-in.

For this deliverable, use the user's explicit destination first, then the active profile’s `settings.workflow.artifactLocation`. A project-relative directory such as `docs/changes/catalog/` holds the spec with its acceptance criteria and decisions. A conversational setting or absent destination keeps it in the response. Interpret an existing descriptive setting as a convention, not a literal filename.

Use the `workflow` conventions where enabled. Read the named request, issue or existing specification and trace the current public journey, component or service operation to establish its starting behavior. Preserve existing requirement identifiers on revisions.

State the user outcome, scope and exclusions. Give each independent requirement a stable identifier or short name. Write an initial state, action and observable result. Include failure, recovery and compatibility with existing consumers where these affect acceptance. For example, an existing client submitting a record without a newly optional field should still get the agreed status and read-back result. For a route, describe what a user at its URL can observe.

Reserve implementation choices for planning unless the user constrains them. Record assumptions and decisions that would change the behavior or its acceptance test. Use the requested artifact location or return the specification in the conversation. Clear behaviors can proceed directly to planning.
