---
name: tasks
description: Decompose an agreed frontend plan into dependency-ordered tasks with owners, paths and observable completion checks.
---

# Derive tasks from the accepted plan

Locate the nearest `frontend-architecture.json` from the affected code toward the repository root. Read its `modules`, `settings`, `checks` and `commands`. Apply guidance for enabled modules and resolve actual paths and commands in the consumer checkout. When a module is absent, leave that integration out. Without a profile, use established repository conventions and identify which project-specific rules you could verify.

This is an optional `workflow` procedure. When the profile omits `workflow`, follow the user's ordinary request directly. Apply the procedure below only when the user explicitly requests this deliverable or invokes this skill. Keep other workflow stages and their artifacts opt-in.

Follow the user’s destination or `settings.workflow.artifactLocation`. For a project-relative artifact directory, read the stored plan and write the dependent checklist beside it with stable task IDs and acceptance evidence. For a conversational workflow return the checklist in the response.

Apply enabled `workflow` conventions. Read the agreed requirements, implementation plan and referenced contracts. Reconcile existing tasks, preserving their identifiers and completed work. Split along independently verifiable behaviors and place prerequisites before their dependents.

For each item give its identifier, concrete action, paths or public boundary, prerequisite task IDs and a completion check. Link it to a requirement or name the downstream task it enables. Include affected public callers and slice guides. For a regression or changed contract, schedule the failing assertion on the previous implementation first and rerun the same check after the change.

For example, with `codegen` one task owns the schema and regenerated client together; the consumer task depends on that result. Label work parallel only when inputs are ready and writes, generated files, servers, ports and test data can be kept independent. Check every requirement for an implementation task and a means of verification. Return the ordered checklist alongside the existing plan or in the response. Create external cards only when requested.
