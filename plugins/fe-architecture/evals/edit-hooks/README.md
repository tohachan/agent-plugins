# Should a project lint after each agent edit?

Keep lint-on-edit as a project opt-in. The shipped plugin has no automatic post-edit hook. Both measured CLIs delivered the event, but per-edit lint reported the same intermediate error twice in a three-operation change that finished clean. For a defect that survived editing, both staged lint and clean-checkout lint detected it. Early feedback is useful when expensive downstream checks would otherwise delay the signal, or when measurements on the project's own edit sequence show less rework.

## Timing sample

A single-file JS fixture enabled ESLint's `no-undef`. Three consecutive edits introduced an undefined identifier, renamed its export, then repaired the expression. Each hook launched a fresh ESLint process against that file. These are local wall times for the lint subprocess, excluding agent reasoning and hook startup. They describe this fixture and machine.

| Host | Event and evidence | Lint after edits 1 / 2 / 3 | Diagnostics before staging |
| --- | --- | --- | --- |
| Codex CLI 0.173.0 | A live assistant made three separate `apply_patch` calls. The real host dispatched PostToolUse on all three. | 208 / 211 / 227 ms | Two repeated no-undef errors, then clean |
| Claude Code 2.1.336 | A local protocol fixture supplied three Edit calls to the real CLI. Its editor changed the file and its hook ran on all three calls. This run measured dispatch with scripted tool choices. | 326 / 213 / 205 ms | Two repeated no-undef errors, then clean |

The hook recorded diagnostics without coaching or blocking the assistant. The sample does not estimate whether an interactive repair loop saves time or how much a particular assistant reworks code.

## Repeat the index and checkout comparison

From the checkout's `tools/frontend-checks` directory with its locked dependencies installed, run:

```sh
node ../../plugins/fe-architecture/evals/edit-hooks/measure.mjs
```

The replay creates disposable Git repositories, lints after each edit, stages the intended final file and changes the worktree to the opposite result. It then runs the actual staged checker and lints a clean checkout of the staged commit. A sample repaired run took 675 ms across edits, 258 ms on the index and 233 ms in a clean checkout. In a second run an undefined identifier survived the final edit. All three gates detected the defect and the uncommitted repair did not mask it in the index. Rerun this measurement on the actual repository before choosing a latency budget.

For a host comparison, use disposable config and work directories, the same edit sequence and an observer that reads the event JSON and appends tool name, exit status, diagnostic IDs and elapsed time. In Codex match its patch tool; in Claude Code match the Write and Edit tools you enable. Independently check the resulting file and the count of observed events. Shell writes and external editors require different coverage. For an opt-in integration lint only affected eligible files, deduplicate unchanged diagnostics and retain staged and CI checks for the final change. A multi-file edit can temporarily leave legitimate references unresolved.

Host event contracts: [Codex hooks](https://learn.chatgpt.com/docs/hooks) and [Claude Code hooks](https://code.claude.com/docs/en/hooks).
