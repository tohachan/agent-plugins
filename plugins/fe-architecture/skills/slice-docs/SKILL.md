---
name: slice-docs
description: Create or update a colocated frontend slice guide when its ownership, public contract, dependencies or verification changes.
---

# Document the contract at its owner

Locate the nearest `frontend-architecture.json` from the affected code toward the repository root. Read its `modules`, `settings`, `checks` and `commands`. Apply guidance for enabled modules and resolve actual paths and commands in the consumer checkout. When a module is absent, leave that integration out. Without a profile, use established repository conventions and identify which project-specific rules you could verify.

Use each section only for an applicable active module (slice-docs). If the profile enables none of these, continue the requested work using the consumer’s own conventions.

With `slice-docs`, read the existing guide before changing a slice in the profile's covered layers. In a layered project these often include pages, widgets, features and entities. Create the colocated guide with a new covered slice and update it alongside changes to public behavior, ownership, dependencies or verification. Preserve the existing guide's structure. If the module is disabled, follow any documentation explicitly requested by the consumer.

1. Trace one real action from a principal caller through the named public entry and into the implementation. For a router-owned page, identify the actual route entry and its URL. Cite exported names and import paths, input/output shapes or visible effects. Link detailed wire fields to the canonical schema or types.
2. Explain where state lives, which surface owns an action or domain behavior, where data comes from and which dependency performs writes. Record invariants, validation, compatibility or edge cases evidenced by source, tests or accepted outcomes. For example, cancelling a confirmation leaves a record intact and sends zero requests. If a business rule is ambiguous, flag the open decision and its affected behavior.
3. Link the public interface, consumer and a relevant regression. Give the actual command in the consumer's working directory and the result a reader should inspect. Verify named exports, relative links and commands against the checkout. Report any documented checks you could not run.
