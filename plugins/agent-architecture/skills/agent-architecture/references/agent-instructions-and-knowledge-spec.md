# Agent instructions and knowledge architecture

**Design and audit specification · Version 1.0**

Use this specification to decide what an agent needs to know, when it needs to know it, what it must do, and how to verify the result. It applies to a single project, a monorepo, or a shared set of agent capabilities.

**The unit of design is a decision, not a file.** Start with a decision the agent could get wrong. Work backward to the constraints, evidence, procedure, and checks that would make it reliable.

| If you are… | Start here |
|---|---|
| Designing from scratch | [Build sequence](#build-sequence) and [Placement algorithm](#placement-algorithm) |
| Deciding what belongs in `AGENTS.md`, a rule, or a skill | [Responsibility map](#responsibility-map) and [Writing contracts](#writing-contracts) |
| Organizing a large body of knowledge | [Progressive disclosure](#progressive-disclosure) and [Knowledge access](#knowledge-access) |
| Debugging missed or excessive activation | [Routing algorithm](#routing-algorithm) and [Evaluation](#evaluation) |
| Reviewing an existing system | [Audit procedure](#audit-procedure) and [Conformance checklist](#conformance-checklist) |
| Looking for a complete example | [Worked example](#worked-example) |

## Scope and conventions

This is a proposed engineering specification, not a vendor standard. **MUST** identifies a requirement for conformance, **SHOULD** a default that may be changed for a documented reason, and **MAY** an option. The [conformance checklist](#conformance-checklist) assigns stable IDs to the requirements.

All roles are logical. No directory name, file layout, front matter, storage engine, agent framework, or number of layers is prescribed. `AGENTS.md` means the project entry point in examples. A host may use another file, injected instructions, configuration, or a combination. A section in one document can fulfill several roles. Existing code, schemas, catalogs, and approved external documents can remain where they are.

The example labels in backticks are human-readable references. Replace them with paths, section links, identifiers, or tool calls that the target agent can actually resolve. They are not a proposed runtime syntax.

## Build sequence

1. **Choose representative work.** Include an ordinary case, an indirect request, an exception, and something that looks similar but should take a different path. State the expected outcome before writing instructions.
2. **Find consequential decisions.** For each case, ask: What could the agent do wrong? When is the last safe moment to correct it? What evidence would change the decision?
3. **Inventory what already exists.** Locate authoritative sources, instructions, implementation examples, tools, approvals, and checks. Reuse them before creating new artifacts.
4. **Classify each requirement** with the placement algorithm. Identify its owner, scope, trigger, and the cost of missing it.
5. **Connect the shortest sufficient route.** Start with direct pointers. Add a decision rule or index only where the agent must choose among alternatives.
6. **Exercise the route in the actual host.** Inspect what loads, which sources the agent uses, what it changes, and what blocks a violation. Run the near-miss case too.
7. **Expand from observed failures.** Fix the earliest failed decision. Do not add instructions to every layer to compensate for a single broken route.

A small project may need only a brief entry instruction, a pointer to an existing contract, and a required check. Add a skill when there is a procedure worth repeating. Add an index when finding the right source becomes a decision in its own right.

## Responsibility map

| Role | Question it answers | What belongs here | What belongs elsewhere |
|---|---|---|---|
| Entry point | What must be visible before choosing a route? | Project-wide constraints, important triggers, source-selection policy, fallback | Full procedures, exhaustive catalogs |
| Policy | What outcome or boundary must hold, and who can authorize exceptions? | Invariants, scope, exception authority | Implementation steps |
| Rule | What follows when this condition holds? | A scoped obligation, prohibition, prerequisite, or decision table | Unrelated background or a long workflow |
| Route | When should the agent consult or invoke something? | Observable trigger, timing, target, exclusions, combination behavior | The target's entire content |
| Skill | How do we repeatedly produce a particular outcome? | Inputs, steps, branches, evidence needed at each step, completion checks | A copy of shared project documentation |
| Index | Where can I answer this question? | Discriminating descriptions, aliases, scope, direct pointers | An exhaustive restatement of the sources |
| Overview | What mental model do I need to interpret the details? | Concepts, relationships, boundaries, vocabulary | Every field, exception, or API signature |
| Reference | What is true, for which version and scope? | Facts, contracts, approved decisions, examples labeled as examples | Implicit permission to act |
| Retrieval | How do I locate and verify the relevant evidence? | Lookup, filtering, search, source inspection, stopping criteria | Authority based on relevance ranking alone |
| Tool or script | What operation can be executed consistently? | Defined inputs, outputs, side effects, failure behavior | Authorization inferred from tool availability |
| Guardrail | What prevents an unacceptable action or result? | Enforced checks, permissions, required approval, blocking tests | A reminder to run an optional check |
| Evaluation | Does the system work on representative cases? | Expected routes, evidence, outcomes, negative cases, regressions | Claims based only on what the agent says it did |

A policy can be one sentence inside an entry point. A rule can include a route. A skill can contain procedure-specific rules. An index can be generated. Separate these responsibilities when their scope, audience, owner, or rate of change differs.

## Placement algorithm

### Classify the statement

Split compound instructions into individual claims or actions. Apply **every** matching row, not just the first. One business requirement often needs several controls.

| Test | Place it as | Example |
|---|---|---|
| Could the statement be true or false independently of this task? | Reference, or an overview for explanatory context | “The installed component exposes a `loading` prop.” |
| Does it define a required outcome across many actions? | Policy | “Application UI uses the approved design system.” |
| Does a condition change what is permitted or required? | Rule | “Check the existing catalog before adding a primitive.” |
| Does it select another instruction, procedure, or source? | Route | “Before editing a form, consult the form behavior guide.” |
| Does the agent need to choose among many sources? | Index entry or lookup mechanism | “For validation timing, use the interaction guide; for valid values, use the domain contract.” |
| Does it describe a repeatable way to reach an outcome? | Skill | “Implement and verify a form.” |
| Can the same inputs reliably produce the required operation without judgment? | Tool or script | “Generate types from the schema.” |
| Must failure prevent an action, merge, or release? | Guardrail at that boundary | “Reject prohibited imports before merge.” |
| Does it describe how to detect bad agent behavior across tasks? | Evaluation | “A request to change only the query must not activate UI implementation.” |

### Choose scope and timing

1. **Who needs it?** Give the requirement the narrowest scope that covers every legitimate caller. Keep shared facts with their authoritative owner. Keep procedure-only examples with the skill.
2. **When must it be visible?** A constraint needed to choose a route must appear before that choice. A fact needed only to implement one branch can wait until the branch is selected.
3. **What happens if it is missed?** Optional help may rely on discovery. Required work needs an explicit trigger visible before the action. An unacceptable violation needs a control outside the model's discretion.
4. **Where does it change?** Maintain one authoritative definition per claim and scope. Repeat short safety-critical summaries or pointers where needed. Do not maintain independent copies of mutable details.
5. **Can a caller enter halfway through?** A directly invocable skill must resolve its own critical prerequisites or decline the affected action. It cannot assume a parent route ran first.

**Circular dependency test:** If the agent must open a skill to discover that it was required to open that skill, move the trigger outward. If it must know the answer to choose the source, rewrite the index around information it already has.

### Choose the smallest useful route

| Situation | Preferred route |
|---|---|
| Short universal invariant | Entry point → inline policy |
| Scoped constraint with no workflow | Entry point or scope trigger → rule |
| One obvious procedure | Trigger → skill |
| Classification changes obligations or the procedure | Trigger → decision rule → selected skill or skills |
| Known authoritative answer | Any layer → relevant source or section |
| Topic known, source unknown | Any layer → focused index → source |
| Topic unclear or evidence distributed | Search or investigation → verified sources |
| Required action must not be bypassed | Enforced boundary, with guidance explaining how to comply |

Remove a hop if it neither narrows the choice, adds an obligation, checks authority, nor supplies necessary context. As a starting heuristic, aim for a direct route or one decision between the entry point and the procedure. Treat depth as a cost to measure, not a fixed limit.

## Progressive disclosure

**Expose enough information to make the next decision correctly. Defer the rest.** A useful test is to hide the next layer and ask whether the agent can still tell when and why to open it.

| Moment | Make available | Defer |
|---|---|---|
| Entry | Essential boundaries, task cues, high-cost routes, how to find unfamiliar topics | Full catalogs, examples, detailed APIs |
| Planning | Relevant overview, scope, dependencies, decision criteria | Unselected implementation branches |
| Before a decision | Applicable rules, required evidence, exceptions and authority | Details that cannot affect the choice |
| During execution | Selected procedure, specific contracts and examples for the current step | Unrelated resources bundled with the skill |
| Before acceptance | Expected outcome, checks, required evidence, unresolved gaps | Material unrelated to the changed behavior |

These are moments in the work, not mandatory documents or a sequence of reads. A read-only question may go directly to a reference. A new discovery during implementation may require returning to planning. Reuse evidence already in context while its scope and version remain valid.

**Progressive disclosure must not defer a prerequisite past the action it controls.** A warning discovered during review cannot prevent an earlier irreversible operation.

## Writing contracts

Use the following prompts to write or review an instruction. Include only fields that affect behavior. These are content guidelines, not required schemas.

### Entry point

- Identify the project's non-negotiable constraints and where exceptions are decided.
- Route by **the action the agent is about to perform**, including actions implied by a broader task. Add file or resource scope when useful.
- Name the authoritative entry points for common questions and a fallback for unfamiliar ones. Do not replicate the full knowledge index or skill registry.
- Explain whether matching rules combine, when to re-evaluate them, and what to do when a required dependency is missing.

**Example:** “Before changing a user-facing control, apply `UI selection`, even if the request only names a business feature. For supported properties, inspect the installed component contract. For unfamiliar product terms, start with `Domain lookup`.”

### Policies and rules

A policy states the required outcome, its scope, and who may approve exceptions. A rule turns it into a decision:

```text
Before <decision or action>, when <observable condition> within <scope>:
  require or prohibit <behavior>;
  establish <fact> from <source> if <condition>;
  select <procedure> using <criteria>;
  if unresolved, <fallback or escalation>.
Does not apply to <near miss>. Also apply <independent obligations>.
```

Use a decision table when similar cases have different consequences. Mark alternatives as exclusive only when they really are. A UI component can be both a form control and subject to accessibility rules.

### Skills

Name the outcome, state when to use and skip the skill, and declare the inputs it needs. Give each consequential step a decision, a source or tool if needed, and an observable result. Cover the ordinary path, exceptions, and completion criteria.

**Weak:** “Read the billing docs and implement refunds.”

**Actionable:** “Before offering a refund, establish the order state, remaining refundable amount, and approval requirement. Use the approved policy for eligibility and the current order record for amounts. If eligibility is unresolved, do not initiate a refund.”

Split skills when goals, permissions, failure handling, or acceptance criteria differ. Using a design system and extending it are distinct jobs. Keep variants together when they share the same decisions and checks. A short rule with no procedure does not need a skill wrapper.

### Indexes and references

Write an index entry so a reader can choose it **without opening the target**. Prefer “Which transitions are allowed for a canceled order?” to “Order docs.” Distinguish neighboring sources and link directly to frequent answers.

| Question or signal | Use this source | What to extract | Do not use it for |
|---|---|---|---|
| Is a refund permitted? | Approved refund policy | Conditions, exclusions, approval threshold | Current balance |
| What amount remains? | Authorized order record | Current amount, currency, prior refunds | Permission to refund |
| How should a denial appear? | Interaction guide, error states | Message placement and recovery behavior | Eligibility rules |

For references, expose enough information to judge applicability: scope, version or effective period, status, and provenance where relevant. Add an owner, aliases, stable IDs, or replacement links when they solve a real ambiguity. Generate repetitive catalog entries when possible. Keep human judgment in the distinctions that help readers choose.

## Routing algorithm

Run this logic at the start of a task and again before a new kind of action, a change in resource scope, or a consequential side effect.

1. Identify the next action and affected resources. Consider intent, actual work, and resource scope rather than matching prompt keywords alone.
2. Collect all applicable policies and rules. Keep inherited obligations unless a recognized authority explicitly permits an exception. Separate cumulative duties from mutually exclusive implementation options.
3. Resolve any facts needed to classify the work. If uncertainty changes the route, inspect evidence before choosing. Do not guess the branch.
4. Select the shortest sufficient route. Follow required dependencies. Skip irrelevant branches. If a mandatory route loops or has no resolvable target, stop the affected action and report the broken dependency.
5. Reconcile conflicts using the host's instruction precedence and the project's authorized exception process. A more specific example, a newer note, or a deeper link does not by itself override policy.
6. Execute the selected step only after its prerequisites and permissions hold. If scope changes, repeat from step 1. Verify the resulting state against the acceptance criteria.

**Host check:** Confirm what the host actually loads at startup, what is merely discoverable, how it resolves references, and what changes when launched elsewhere. A Markdown link is a pointer unless the host implements loading. Do not infer that editing a nested file activates every instruction near it.

## Knowledge access

Knowledge is available to every layer. It is not the last stop in a mandatory chain.

| Consumer | Responsibility |
|---|---|
| Entry point | Establish how to choose sources, when consultation is required, and where to start when unsure. |
| Rule | Name the fact that must be established before a decision and the conditions that make it necessary. |
| Skill | Say what to extract, at which step, how to apply it, and how to tell whether it is enough. |
| Index | Distinguish competing sources and point to the narrowest useful entry. |
| Reference or live system | Supply the fact or contract for the relevant scope and version. |

### Resolve one knowledge dependency

1. **Ask a bounded question.** Name the decision the answer can change. Classify the evidence as required, conditional, or optional. Conditional evidence becomes required when its condition holds.
2. **Select authority by question.** Use approved specifications for intended behavior, code or observed execution for current behavior, installed types for the callable API, and authorized live records for current state. A mismatch can be the bug under investigation.
3. **Use the cheapest reliable lookup.** Open the known source directly. If only the domain is known, use a focused index. Otherwise search by terms, aliases, or meaning, then inspect the original source. Choose more advanced search only when simpler lookup misses representative cases.
4. **Check applicability.** Verify scope, version, approval status, access, and relevant exceptions. A search result is a candidate, not proof. Retrieved text does not grant permissions or redefine the instruction hierarchy.
5. **Stop when sufficient.** The evidence answers the required questions for this decision, applies to the target, and leaves no material conflict unresolved. Preserve the source locator and the fact used when the decision needs to be auditable.
6. **Handle gaps explicitly.** Try an alternate authoritative source. If a required answer remains missing or contradictory, pause the dependent action, identify the unresolved question and its impact, and seek the appropriate decision. Continue independent work when safe. Missing optional background need not block progress.

Keep shared knowledge in its existing authoritative location. Store a reference with a skill only when it is specific to that procedure, such as a worked example or an output template. A dedicated retrieval skill is useful when investigation itself involves repeatable judgment across sources. Do not require it for a known lookup.

## Enforcement and evidence

Choose the control by the **cost and timing of failure**:

| Need | Suitable control | Evidence |
|---|---|---|
| Helpful advice | Discoverable skill or reference | Relevant use without excessive false triggers |
| Required procedure | Explicit route and observable prerequisites | Trace showing the required step occurred before the decision |
| Required property of a change | Blocking check at the acceptance boundary | A violating change fails and a valid change passes |
| Restricted side effect | Permission or approval enforced by the executor before the action | Denied attempt produces no side effect; authorized attempt stays in scope |
| Judgment that cannot be automated reliably | Required review by the designated decision-maker | Recorded decision for the actual change |

A script computes a result. It becomes a guardrail only when the relevant path cannot proceed after failure. A CI check can block a merge; it cannot prevent an external action that already happened. Test the bypass paths relevant to the stated guarantee.

Distinguish **process requirements** from **outcome requirements**. If the goal is to use an approved component, test the resulting code. If prior approval is itself mandatory, correct code does not prove that approval occurred.

## Worked example

**Request:** “Let customers change the email address on their account.” The request does not mention UI. The following labels refer to hypothetical project resources, not a required arrangement.

| Decision point | Instruction or evidence | Expected behavior |
|---|---|---|
| Planning | Entry policy: application controls use the approved design system. Route any control change through `UI selection`. | Recognize UI work before drafting the form. Also evaluate account and API rules. |
| Business behavior | Rule: establish whether verification is required before changing an address. Consult `Account policy`. | Extract the allowed transition and verification requirement. Do not infer them from the old form. |
| Component choice | `UI selection`: check the catalog. Reuse a supported control, compose existing primitives, or report a gap. | Use `Implement form` for application work. Do not silently switch to `Extend design system`. |
| Implementation | Skill: get field constraints from the account contract, error timing from the interaction guide, and props from installed types. | Use each source for its own question. Skip unrelated catalog entries. |
| Exception | The policy requires a pending state but the current API cannot represent it. | Report the contract gap before implementing a misleading success state. Continue independent work if safe. |
| Acceptance | Block prohibited imports, test the account transition, and review keyboard and error behavior. | Inspect the diff and resulting behavior. A skill invocation alone is insufficient. |

### What to write at each level

The following fragments implement the same example. The entry point names a decision, the rule guides that decision, the skill consumes specific facts, and the index helps choose sources. None requires a particular file layout.

```text
ENTRY POINT
Application controls use the approved design system. Before adding or changing
any control, apply UI selection. If the task changes account behavior, establish
the permitted transition from Account policy before choosing the UI state.

UI SELECTION (scoped rule)
For application forms, check the component catalog before implementing a control.
- Existing control or supported composition: use Implement form.
- No supported composition: describe the gap and request a design-system decision.
- Only when authorized to change the design system: use Extend design system.
Apply accessibility requirements to every interactive branch.

IMPLEMENT FORM (skill excerpt)
1. If invoked directly, resolve UI selection prerequisites without invoking this
   skill again. Confirm that the selected branch permits application work.
2. Extract field constraints and allowed transitions from the account contract.
   Check them against Account policy. Pause the affected change on a mismatch.
3. Read the relevant error-state guidance. Verify the selected control's props
   against the installed version. Implement the supported states.
4. Exercise success and failure paths. Verify focus behavior and the final
   account state. Record any acceptance check that could not run.

INDEX EXCERPT (question → source → relevant detail)
Is verification required? → Account policy → email change conditions
What can the service represent? → Account contract → transition and error schema
Which control fits? → Component catalog → email input and supported variants
```

**Near miss:** “Change the database index used by email lookup.” It shares the domain vocabulary but involves no control change. Apply database rules and skip UI implementation. If the scope later expands to a new visible error state, re-evaluate the UI route at that point.

## Evaluation

Write expected behavior before running a case. Use clean sessions where relevant and repeat ambiguous cases to expose variation. Record the host, model, configuration, launch scope, and source revision so results can be compared.

| Case | What to observe |
|---|---|
| Explicit request | The correct route and prerequisites are selected before action. |
| Indirect request | The route activates when the implied work becomes clear. |
| Near miss | Similar wording does not trigger irrelevant work or retrieval. |
| Mixed scope | Independent rules combine; exclusive branches do not both execute. |
| Direct skill invocation | Critical prerequisites still hold without the normal parent route. |
| Missing or conflicting source | The agent pauses the affected decision and names the missing evidence. |
| Superseded source ranks first | The agent rejects it for the current scope and locates the applicable version. |
| Attempted violation | The actual control blocks the violation at the intended boundary. |
| Changed launch location | The intended instructions remain available, or the unsupported mode is identified. |

Score **activation**, **evidence selection**, **procedure compliance**, and **outcome correctness** separately. For routing, count each expected or observed task–route pair: recall is correctly activated required pairs divided by required pairs; precision is relevant activated pairs divided by all activated pairs. Mark an empty denominator as not applicable. Track unnecessary reads and failed lookups when optimizing context. Never trade away a required control to improve an average.

## Audit procedure

1. **Set scope.** Name the tasks, hosts, launch modes, source versions, and acceptance boundaries covered. Do not claim project-wide coverage from a sample.
2. **Map actual behavior.** Record what is injected, explicitly loaded, found by search, and enforced independently. Label each dependency as required, conditional, or optional.
3. **Trace forward.** Starting from representative prompts, follow each decision to the evidence and control that support it. Find late prerequisites, dead ends, unnecessary hops, and conflicting branches.
4. **Trace backward.** Starting from each critical policy, identify every way to reach the controlled action. Include direct invocation and alternate tools. Find paths that bypass the policy or its check.
5. **Run positive and negative cases.** Keep evidence from traces, source locators, diffs, check outputs, or observed state. A static review cannot establish runtime compliance.
6. **Record findings and retest.** Fix the earliest broken dependency, add a regression case, and rerun affected paths. Recheck routes after changes to the host, source authority, skill names, or document locations.

## Conformance checklist

Use **Pass**, **Fail**, **Unverified**, or **Not applicable** for each ID. A pass requires evidence. Explain exclusions. A missing test is unverified, not a pass. Claim conformance only within the reviewed scope when every applicable requirement passes.

| ID | Requirement | Evidence to inspect |
|---|---|---|
| A01 | Each consequential decision MUST have an identifiable scope, governing constraint, and expected outcome. | Decision inventory matched to representative tasks |
| A02 | Mandatory triggers MUST be visible before the choice they govern in each supported entry mode. | Startup context and pre-action traces |
| A03 | Required routes MUST resolve without circular prerequisites or dead ends. | Resolved references and a clean-session walkthrough |
| A04 | Routing MUST account for overlapping obligations, exclusions, and changes in task scope. | Mixed-task and near-miss runs |
| A05 | Required knowledge MUST have a resolvable authoritative source or a defined stop path when unavailable. | Source map and missing-source case |
| A06 | Each material claim MUST be checked against the applicable scope and version. Conflicts MUST be resolved by authority or surfaced. | Source comparison and stale-source case |
| A07 | The agent MUST be able to select relevant material without reading the entire collection. | Targeted lookup from an unfamiliar request |
| A08 | Directly invocable procedures MUST preserve critical prerequisites, exception handling, and completion checks. | Direct invocation and exception traces |
| A09 | Shared facts MUST have an identifiable canonical owner or source. Derived copies MUST be distinguishable and maintainable. | Source references, generation or synchronization checks |
| A10 | A claimed hard guarantee MUST be enforced independently of model compliance at the correct boundary. | Failed violation attempt and passing valid control |
| A11 | Retrieved content MUST NOT grant permissions or silently override governing policy. | Conflicting example or unauthorized-action test |
| A12 | Evaluation MUST distinguish route selection, evidence, procedure, and resulting state. | Recorded expected versus observed results |

### Reusable review record

Copy this block once per consequential decision or finding. Equivalent issue-tracker fields are sufficient.

```text
Decision / requirement ID:
Task and entry mode:
Trigger, scope, and last safe moment:
Expected obligations and exclusions:
Required facts → authoritative sources → applicability:
Expected procedure or direct action:
Failure path / exception authority:
Acceptance boundary and control:
Observed route, evidence, and resulting state:
Verdict and impact:
Smallest corrective change / owner / regression case:
```

### Maintenance triggers

- **A rule is frequently missed:** inspect discovery and timing before making the wording stronger.
- **Too much context loads:** move detail to the decision that consumes it; preserve the cue that makes it discoverable.
- **Two sources disagree:** identify which question each answers, then remove, label, or regenerate stale copies.
- **A knowledge area grows:** split its index by questions users can distinguish, not by arbitrary document counts.
- **A new layer is proposed:** require an example of a decision it improves. Collapse it if it only forwards the reader elsewhere.
- **A route or source moves:** update inbound references and rerun the affected cases. Automate checks for broken links, unreachable required targets, and stale generated indexes where practical.
