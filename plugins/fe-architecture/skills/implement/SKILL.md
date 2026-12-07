---
name: implement
description: Execute an agreed frontend task list, reproduce regressions and verify accepted behavior through the consumer's normal entry points.
---

# Implement the next ready task

Locate the nearest `frontend-architecture.json` from the affected code toward the repository root. Read its `modules`, `settings`, `checks` and `commands`. Apply guidance for enabled modules and resolve actual paths and commands in the consumer checkout. When a module is absent, leave that integration out. Without a profile, use established repository conventions and identify which project-specific rules you could verify.

This is an optional `workflow` procedure. When the profile omits `workflow`, follow the user's ordinary request directly. Apply the procedure below only when the user explicitly requests this deliverable or invokes this skill. Keep other workflow stages and their artifacts opt-in.

On a fresh session read the accepted spec, plan and checklist from the user’s named source or `settings.workflow.artifactLocation`. In directory mode update the existing checklist with completed task IDs and verification evidence. When the prior conversation is the only source and required decisions are unavailable, ask for the missing decisions before implementing them.

When adding a component with `ui` enabled, follow the [component creation procedure](../ui/component-creation.md) before writing its files.

Start with the accepted requirements, specified tasks and dependencies and inspect the existing diff. Follow the enabled `workflow` conventions. Resume at the first unfinished task whose prerequisites are satisfied. A small request and acceptance example may already provide the complete plan. Preserve unrelated work.

1. Read the affected guide when `slice-docs` is active. Follow its public entry to a real caller. Apply the guidance for the boundary being changed and the consumer's configured language and toolchain.
2. For a regression or changed contract, run the smallest observable assertion against the previous behavior and confirm it fails for the intended reason. Modify the owning module, then rerun the same check. If the old implementation cannot be exercised through the new interface, record the incompatibility and use the closest supported caller.
3. Match adjacent formatting. Use the project's naming, import grouping and comment language. A full React/TypeScript convention uses PascalCase components and types, camelCase functions and values, English comments, type-only imports, and groups React/external packages before project aliases and relative imports. Preserve the guide and its proof, schema and regenerated outputs in the same change when their modules are enabled. Sequence tasks that write shared outputs.
4. Exercise each acceptance scenario at the public boundary. Resolve `commands` against the consumer's manifest or instructions. For example, a full profile can bind `typecheck`, `lint`, `unit`, `service`, `e2e`, `storybookBuild`, `storybook`, `codegen`, `bundle` and `full` to local commands. Select the relevant check during the edit and run the aggregate gate before handoff when configured. With `operations`, consult [the local setup and validation procedure](references/local-operations.md) for command sequencing, dependency updates and CI parity.
5. Record each command, observed result and affected requirement alongside the task. Mark completion only when its acceptance criteria pass. Report environmental blockers with the actual error and remaining verification. Hand off the implementation, evidence and outstanding items in the existing task list or response.
