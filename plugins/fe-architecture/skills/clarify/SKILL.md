---
name: clarify
description: Resolve consequential ambiguities in an existing frontend specification before planning or implementation.
---

# Resolve the decision that changes acceptance

Locate the nearest `frontend-architecture.json` from the affected code toward the repository root. Read its `modules`, `settings`, `checks` and `commands`. Apply guidance for enabled modules and resolve actual paths and commands in the consumer checkout. When a module is absent, leave that integration out. Without a profile, use established repository conventions and identify which project-specific rules you could verify.

This is an optional `workflow` procedure. When the profile omits `workflow`, follow the user's ordinary request directly. Apply the procedure below only when the user explicitly requests this deliverable or invokes this skill. Keep other workflow stages and their artifacts opt-in.

Where a directory in `settings.workflow.artifactLocation` holds the existing spec, apply the clarification there. Follow a user's explicit destination and preserve a conversational spec in conversational mode.

Follow the consumer's `workflow` conventions where enabled. Start from the named request, issue or specification. Trace uncertain behavior to the existing public route, UI, schema or tests and identify what they already establish.

Prioritize outstanding choices by their effect on public contracts, scope and acceptance tests. Explain the actual alternatives in terms of externally visible results. For example, after a full update omits an optional field, a subsequent read might return its old value or show it cleared. Ask about the highest-impact outstanding decision first. When decisions were delegated, choose an option and label the assumption.

Apply each decision to the affected requirement and acceptance scenario, replacing contradictory wording. Keep a short decision record if it changes an earlier agreement. For a conversational specification, return the revised passage there. Identify any remaining decision that blocks planning.
