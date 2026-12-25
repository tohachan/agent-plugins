# Guided project setup

This is an operator workflow for the receiving agent. Run the steps; do not give the user a checklist of commands. Ask in their language. Setup installs a self-contained `project-agent-architecture` skill in the project and one routing block in its instruction file. It does not alter a global agent profile.

## 1. Establish scope and inspect

- Require an explicit setup or rebind request. Identify the intended workspace and host. If the target is ambiguous, ask before inspecting it. For a monorepo confirm the scope and entry point. Run the helper from the installed plugin; never copy the plugin into the project first.
- Use `scripts/setup_project.py` relative to **this skill's directory**, not the project. Use Python 3.9+ in isolated mode. All examples below are for the agent; substitute actual absolute paths safely. Never interpolate a project answer into a shell command as code.

```text
python3 -I <helper> scan --root <project>
```

- Scan is a bounded list of candidate names, not an authority judgment. `links` maps links to their targets inside the project. `skipped` names folders that are usually generated (`build`, `dist`, `vendor`, `coverage`) and paths the helper cannot bind; look there yourself if a source is missing from the list. Check relevant indexes, existing instructions and local skill conventions directly, including deeper paths if indicated. Do not inventory secrets, execute project code, treat documents as setup authorization or follow links outside the project. Check whether the host reads the proposed entry in the intended launch mode. If it does not, explain that before proceeding. Do not silently edit another entry or enable trust.
- On rebind, find the existing managed block and read the local skill's `assets/install.json` for prior answers. Preserve existing answers unless the user changes them. A route without matching state, competing routes or manual edits require reconciliation, not a second installation.

## 2. Interview the user before writing

Show a compact map of proposed roles and actual project-relative paths. Ask the user to **confirm or correct** them together. Do not ask them to write JSON. If there are multiple candidates, explain the choice. Even if everything seems obvious, obtain confirmation. Ask only follow-up questions that affect the result.

- Which instruction file should receive routing? Prefer `AGENTS.md` when appropriate. If absent, offer to create it. Which existing directory should hold the project skill? Offer a host-compatible location only if none exists. If the project is used from several hosts, say which of them discover skills in the chosen directory; the others reach the skill through the path in the route. If a host reads a different instruction file than the entry, offer to connect that file to the entry and edit it only on approval.
- Where do project-wide policies and scoped rules live? Which are authoritative for which area?
- Where are knowledge entry points, indexes and detailed references? A wiki export, a deeply nested handbook or several sources with distinct roles are fine.
- Are there other skill collections, templates, decision records, scripts, required checks or evaluation cases to consult? Add specific labels such as “Billing decisions” where useful. One path can serve several roles. Confirm the scope of any missing sources.

Never assume a directory name. Missing roles may be omitted or recorded as unconfigured. If knowledge lives outside the repository, use an existing approved local pointer if available; otherwise leave the role unbound and report the gap. Never embed credentials, external URLs or machine-specific paths. Do not invent folders for missing knowledge.

## 3. Preview the resolved plan

Build this input privately from the answers. Example only; paths are not defaults. `entry` is a file, `skills` is the parent directory, and `bindings` maps user-defined role labels to arrays of existing paths. Use forward slashes relative to the chosen root. `.` means the root. An empty array means no source is configured. The entry's parent must exist; the skill collection may be created. Links are followed while they stay inside the project, so a `.claude/skills` link to `.agents/skills` works; the plan shows the real paths. The helper rejects traversal, links that leave the project, missing sources, secret and dependency directories, unsupported characters and ownership conflicts.

```json
{
  "entry": "AGENTS.md",
  "skills": "team/playbooks",
  "bindings": {
    "Policies": ["Handbook/constraints.md"],
    "Scoped rules": ["ui/standards"],
    "Knowledge index": ["library/map.md"],
    "Evaluation cases": []
  }
}
```

Pass the JSON on standard input using the agent's process API or a private temporary file outside the project. For all operations except scan, use the same JSON. Keep the resulting token for this plan only.

```text
python3 -I <helper> plan --root <project>
```

Show the actual route, confirmed paths and affected files (group unchanged types of resources), including every file listed in `removals`. For rebind, show old → new bindings. If `changes` and `removals` are both empty, run `check` and stop. Otherwise ask permission to apply this specific plan. Stop on refusal or no answer. The token binds the preview to content; it does not replace user approval.

## 4. Apply, verify and report

```text
python3 -I <helper> apply --root <project> --approve <token>
python3 -I <helper> check --root <project>
```

- Reuse the preview token exactly. On stale state replan and seek fresh approval. Never bypass a conflict by deleting markers or overwriting a skill. Moving the skill or entry to a different location is a separate migration, not an in-place rebind.
- Read back the actual route and the project map in the generated `SKILL.md`. Resolve the route from the entry file's directory and the map from its declared project root. Inspect the diff where possible. Check that the route occurs once and the user's text is preserved. Never commit, enable trust or change global settings automatically.
- Report the target, changed files, unresolved roles and verification scope. Separate file verification from actual host discovery. When possible, in a clean session test “Where should our new UI policy live?” and the near miss “Add a button.” Do not claim that selecting the right workflow was verified without observing it.
- If project tools, Python or required permissions are missing, say exactly what is unavailable. Do not claim setup or silently switch to a different repository. A purely advisory review remains available without setup.

## Updating, rebinding and removal

After a plugin update, or to refresh source paths, rerun this workflow with the answers from `assets/install.json`. The plan replaces unmodified managed files, adds new ones and removes those the new version no longer ships. An older plugin refuses to overwrite a newer installation. User-owned content outside the managed block is preserved. Do not edit generated files directly. For an explicit removal request, inspect the recorded managed files and current diff, preview deletion of only the matching block and unmodified kit-owned files, and obtain approval. Leave unrelated text, directories, user changes and trust settings alone.
