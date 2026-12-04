---
name: analyze
description: Review a frontend specification, plan and task list for coverage, contradictions and sequencing in read-only mode.
---

# Check that each requirement can be implemented and verified

Locate the nearest `frontend-architecture.json` from the affected code toward the repository root. Read its `modules`, `settings`, `checks` and `commands`. Apply guidance for enabled modules and resolve actual paths and commands in the consumer checkout. When a module is absent, leave that integration out. Without a profile, use established repository conventions and identify which project-specific rules you could verify.

This is an optional `workflow` procedure. When the profile omits `workflow`, follow the user's ordinary request directly. Apply the procedure below only when the user explicitly requests this deliverable or invokes this skill. Keep other workflow stages and their artifacts opt-in.

Use the configured `settings.workflow.artifactLocation` to locate the inputs in directory mode. Return the review in the requested place while preserving the read-only status of the source artifacts.

Keep this review read-only, including policy and architecture rules. Inspect the specification, plan and tasks supplied in files, cards or conversation. Identify missing inputs and bound conclusions to the available evidence. Use consumer `workflow` conventions where active.

Map each requirement to a planned change, implementing task and verification. Trace implicated source paths and applicable rules. Check for ambiguous acceptance, duplicate work, contradictory terms, incorrectly ordered prerequisites or independent-looking tasks writing the same files. Examples include a `codegen` contract change without regeneration, a cross-slice deep import with `architecture`, or a state change without an observable assertion.

Order findings by impact. For each, cite the requirement and source location, explain the consequence, identify the affected task and propose a concrete correction. Distinguish blockers from improvements. List requirements without coverage and tasks without a requirement or prerequisite purpose. Leave all reviewed material intact.
