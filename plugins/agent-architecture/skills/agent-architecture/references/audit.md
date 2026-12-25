# Audit an existing system

Use Audit procedure, Conformance checklist and Evaluation from the specification. Use the audit report for full reviews. For a narrow diagnostic, list the relevant IDs and explicitly exclude broader conformance claims.

1. Establish host, launch modes, revision, available evidence and scope. Inspect instructions and links read-only. Separate automatically supplied context, discoverable resources, material actually read and independently enforced checks.
2. Trace a representative request forward to the acceptance boundary. Trace each high-cost obligation backward through alternative entry points. Check direct skill invocation, unfamiliar sources, indirect prompts, near misses and changes of scope.
3. Record evidence by path plus section, trace or observed check. For runtime tests use a safe authorized environment. If missing, specify the required test. Do not trigger real external effects for an audit.
4. For a full review, assess every A01–A12 against the actual specification. Use **Pass** only for an evidenced requirement, **Fail** for a demonstrated violation, **Unverified** for insufficient evidence, and **Not applicable** only with a reason. A broken pointer proves a structural defect; a missing trace alone does not prove runtime failure.
5. Prioritize by consequence. Identify the earliest broken decision, smallest correction, owner if known and a regression case. Report route selection, evidence selection, procedure and outcome separately. Do not edit the target in audit mode.
6. State what was not tested. A total score cannot conceal a failed guardrail. Claim scoped conformance only when every applicable requirement passes.
