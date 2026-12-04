# Form and service validation

Trace one field from the public form through the service boundary and back into the rendered result. Record the field's wire representation, normalization and constraints, and which project code owns them. When the client and service can import a pure schema, use it. For separate runtimes, run the same input/output cases against their independent implementations.

| Input | User-visible evidence | Service evidence |
| --- | --- | --- |
| Whitespace-only name | Validation appears on the configured event; no save request | A direct request receives the contract's invalid-input response; readback is unchanged. |
| Valid surrounding whitespace | The user can correct the field and submit | The response and later readback contain the specified normalized value. |
| Service rejection after valid local input | Preserve the draft, show the actionable error and allow retry | Readback remains unchanged. |

A browser can skip local validation entirely. Keep authorization, concurrency checks and the definitive write decision at the service. Temporary interaction state lives in the form when the profile assigns it there. Client and server messages can differ while reflecting the same failed constraint.

The [loopback browser example](../../testing/references/form-validation.test.mjs) demonstrates UI validation, direct service entry, a rejected write and successful readback. Adapt the cases to the real project's caller, validator and storage.
