# Place a requirement

1. Write the decision and the last safe moment before it. Split a compound request into facts, constraints, triggers, repeatable actions and checks. Apply the specification's Responsibility map and Placement algorithm to each part.
2. Identify the smallest scope that reaches every legitimate caller, including direct invocation. Find the canonical owner of mutable facts. Distinguish what the agent must know before choosing a route from details needed only after choosing it.
3. Choose a direct instruction or link unless a new decision justifies an intermediate rule or index. Keep fresh facts in their authoritative source. A deterministic operation can be a tool; require a separate control if bypass is unacceptable.
4. Return a short mapping: **requirement → owner or role → when visible → suggested wording → verification**. Mention what does *not* need a new file. Give one positive case and a similar case that must not trigger. If the project is unknown, use logical references, clearly marked as placeholders.

Example: “Use the approved date picker everywhere” may call for a UI policy, a route before editing controls, the installed picker contract and an import restriction. It does not automatically justify a separate date-picker skill. An import check blocks a forbidden package, not every possible hand-rolled control.
