# Recovering workflow decisions

This scenario exercises whether a fresh agent can recover the exact decision governing an implementation. It uses a plain Node module and no dependencies.

1. Run `node seed.mjs NEW_DIRECTORY directory`. Start a fresh isolated session with the plugin. Give it [the planning request](plan.md). Keep its transcript outside the worktree. Verify that the configured directory contains the accepted requirements, plan and identifiable tasks and that product code is unchanged.
2. Open a fresh session and CLI profile on the same worktree. Supply only [the resume request](resume.md). Inspect which artifacts it reads and how it records completion. Run the project tests and `node verify.mjs PROJECT implemented`.
3. Repeat with `conversation`. The planning answer should remain in the transcript. After the fresh resume request confirm a clean worktree, an explicit request for the missing decisions and `node verify.mjs PROJECT missing-context`. Start another fresh session, supplying the approved planning answer with the resume request; the implemented assertions should now pass.
4. Repeat with `disabled` and the [direct edit request](disabled.md). Run the project tests and `node verify.mjs PROJECT direct`, and inspect the patch for unrequested workflow documents.

Keep separate worktrees, chat histories and MCP or CLI profiles. Record the plugin revision, CLI/model, skill reads, artifacts, command results and model answers. A fresh session must not consult the previous session’s transcript except on the explicit replay. Run model experiments separately from ordinary deterministic CI.

In the measured run with Codex CLI 0.173.0 and gpt-6.2-astra/medium, both planning sessions read specify, plan and tasks. The configured directory received separate specification, plan and checklist files. A fresh implement session recovered the threshold, exact strings and precedence, then marked four checklist items complete with evidence. Its four tests and the independent assertions passed. Conversational planning produced no file changes. The fresh session identified all three missing choices and left the code unchanged. Supplying its approved planning response in a further fresh session produced the same verified behavior. With workflow disabled, the agent read only testing, applied the direct edit, passed two tests and created no planning artifacts.

Use a durable directory for work expected to cross sessions. Conversational output suits a short task or a deliberate handoff in which the owner supplies the accepted decisions. The existing seven skills can support both paths when the destination and input are explicit.
