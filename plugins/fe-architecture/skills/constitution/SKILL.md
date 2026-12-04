---
name: constitution
description: Review or amend standing frontend engineering rules and their enforcement when a project policy decision is requested.
---

# Review or amend a standing rule

Locate the nearest `frontend-architecture.json` from the affected code toward the repository root. Read its `modules`, `settings`, `checks` and `commands`. Apply guidance for enabled modules and resolve actual paths and commands in the consumer checkout. When a module is absent, leave that integration out. Without a profile, use established repository conventions and identify which project-specific rules you could verify.

This is an optional `workflow` procedure. When the profile omits `workflow`, follow the user's ordinary request directly. Apply the procedure below only when the user explicitly requests this deliverable or invokes this skill. Keep other workflow stages and their artifacts opt-in.

For a requested decision record follow the user's destination or `settings.workflow.artifactLocation`; a project-relative workflow directory can hold the record alongside the existing plan. Preserve the project’s own location for standing policy.

Read the rule in the consumer’s always-on repository instructions, the relevant canonical skill/profile binding and the implementation or check that enforces it. Identify the failure it prevents, the specific case motivating a change, and the effect on existing routes, slices and public consumers. Apply the enabled `workflow` conventions. Determine whether this case warrants an amendment or a narrow exception.

For a review, provide the existing rule, proposed text, rationale, compatibility impact and migration. For an authorized amendment, edit the source that owns the rule. Keep the always-on summary, relevant profile or skill, developer documentation and executable enforcement consistent. In projects with more than one agent entry point, ensure each resolves the same canonical guidance. For an import rule, exercise at least one permitted public import and one rejected import through the actual linter.

Record a lasting change in the project's existing review record, such as the pull request. Include previous and proposed behavior, rationale, affected callers, migration and proof. A reviewed commit versions the policy. A one-off exception belongs at the narrowest use site that needs it, with its reason and the invariant that still holds. Apply the current accepted rule to other callers until the amendment is accepted.
