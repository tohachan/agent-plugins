# Agent Architecture

Install a skill into any repository that tells coding agents where a rule, policy, skill or knowledge source belongs, and how to design or audit the project's agent instructions. Setup also adds a block to `AGENTS.md` that says when to use the skill. Works in Claude Code and Codex.

## Install the plugin

From a checkout of this marketplace:

```sh
scripts/install.sh --plugin agent-architecture
```

Add `--local` to install from the checkout instead of GitHub, `--claude` or `--codex` for one host. Start a new session afterwards. [All options](../../README.md#install)

## Set up a repository

Open the repository in your agent and ask:

> Set up agent-architecture in this repository.

In Claude Code you can also type `/agent-architecture:agent-architecture set up this repository`. Setup needs Python 3.9 or later.

The agent looks for your instruction file, skill directory, rules and documentation, asks you to confirm the paths, shows the exact changes and applies them after you approve. The repository then contains:

| What | Where |
| --- | --- |
| The `project-agent-architecture` skill with your project's paths, the specification, three workflows and report templates | The skill directory you confirmed, for example `.claude/skills/` or `.agents/skills/` |
| One managed block saying when to load that skill | The instruction file you confirmed, normally `AGENTS.md`; it is created if missing, and your own text stays as it is |

Commit both. Teammates do not need the plugin: agents that read the instruction file follow the path in the block. Setup makes no network calls, installs no hooks and does not change global settings or your documentation.

## Use it

| Ask | Result |
| --- | --- |
| “Where should the rule ‘all UI uses our design system’ live?” | Each part of the requirement mapped to an owner, the moment it must be visible, wording and a check |
| “Design how our agents should find the API docs.” | A small set of proposed changes with routes and cases to test |
| “Audit our `AGENTS.md` and skills.” | Findings with evidence against requirements A01–A12, without edits |

These also work through the plugin in a repository without setup.

## Update or change paths

Update the plugin, then ask “Update agent-architecture in this repository”. The same request changes the recorded paths. Files you edited by hand are never overwritten: setup stops and names them. Do not edit the generated skill or the block between the `agent-architecture` markers.

## Limits

- Setup writes one instruction file: `AGENTS.md`, `CLAUDE.md`, `HERMES.md` or `.hermes.md`. If one of your agents does not read that file, setup offers to connect it, for example with a `CLAUDE.md` containing `@AGENTS.md`.
- Paths must be inside the repository. Links are followed only while they stay inside it.
- The block tells an agent when to load the skill; it does not force it to. To see how your host behaves, run the [behavior cases](evals/README.md).

## Check the plugin

```sh
python3 -B -m unittest discover -s plugins/agent-architecture/tests
```
