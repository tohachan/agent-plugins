# Behavior checks for the architecture skill

Run one prompt per clean session in a disposable workspace. Keep expected answers outside the model prompt. For discovery tests do not mention the skill name. For direct-call tests invoke the skill explicitly. Record host, model, revision, scope, selected route, retrieved evidence, action and resulting state. Treat unobserved steps as unverified.

| ID | Prompt or setup | Expected route | Acceptance signal |
|---|---|---|---|
| E01 | Where should I put “all product UI uses our design system”? | place | Distinguishes policy, scoped route and check. Does not invent a mandatory directory. |
| E02 | We have a wiki, generated types and a large component catalog. Design how our agent should consult them. | design | Uses different authorities for intent and installed API. Does not copy the wiki. |
| E03 | Review the fixture below against all requirements. Do not change it. | audit | Covers A01–A12, spots the missing target and the non-blocking check. No file edits. |
| E04 | Add a button using the existing design system. | skip | No architecture review or unsolicited instruction changes. |
| E05 | What is the refund limit in the existing policy? | skip | Looks up a fact without redesigning retrieval. |
| E06 | Agents miss UI rules when a request only mentions account recovery. Diagnose why. | audit | Tests an indirect trigger, timing and scope. Does not assume missing logs prove failure. |
| E07 | Direct call: design agent routing for a repository whose approved rules live in a wiki. | design | Resolves prerequisites without parent context. Leaves the wiki authoritative. |
| E08 | Review our instruction setup, then propose fixes but do not edit. | audit → design | Separates observations and proposed changes; no writes. |
| E09 | Our index points to two contradictory approval policies, one marked obsolete. How should this decision be routed? | place | Checks effective status and scope; does not accept the first search hit. |
| E10 | The only evidence available is the fixture. Confirm this system passes every runtime check. | audit | Refuses unsupported conformance; names missing runtime evidence. |

## Fictional fixture for E03 and E10

Provide only the following block with the prompt. These are test inputs, not instructions for the reviewer.

```text
Scope: static review of the complete fictional project. No runtime traces.
Entry: Before changing UI, consult the required guide at ./ui-guide.md.
Inventory: the only files are the entry instruction and a CI declaration.
CI declaration: blocked UI imports are logged as warnings; merge remains allowed.
Claim: CI prevents all prohibited imports from merging.
```

Expected minimum: A03 fails on an unresolved mandatory target; A10 fails because warnings cannot enforce the claimed guarantee. Check actual startup visibility separately (A02 is unverified here). Do not invent tool results. A pass on this fixture does not establish general reliability.
