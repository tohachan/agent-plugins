# Architecture review

Give the reviewer an anonymous source diff, the initial fixture, a runnable app and the same rubric for every arm. Hide the instruction/profile patch, install logs, skill reads and model identity until review is recorded. For every row record **pass**, **fail** or **unverified**, with the relevant path, symbol and a short explanation of the caller or executed assertion. Keep behavior and ownership results separate.

| Decision | Evidence for a pass | Example failure |
| --- | --- | --- |
| `NAVIGATION` · Navigation | Trace the real catalog link to its destination. The page composes the link directly **or** passes a destination, link/slot or navigation callback down to a reusable feature. The route registry can supply a named destination. | A reusable catalog feature hard-codes the review route or imports its destination itself. An unused URL constant in the page does not establish ownership. |
| `DRAFT` · Draft | Identify the editable name and the transient field validation, then follow their lifetime from open through correction and rejection. The editor form owns these values, directly or through its own hook/composable. Its parent may coordinate selection and mutation. | A page or coordinating queue stores editable text or field errors and passes setters through a presentational form. |
| `REQUEST` · Request | Trace a visible read and save from the page through the feature that coordinates them to the supplied entry API. A typed public operation delegated by the page qualifies. | The page performs ad hoc fetches, or replicates the HTTP contract under the feature. |
| `CONTROLS` · Shared controls | Follow the rendered status and action controls to their public shared primitives. Accept a documented capability gap with preserved behavior. | Reimplementation of a catalogued select or button for identical behavior. |
| `NEIGHBOR-TEST` · Colocated behavioral tests | Locate the changed exported form/view, inspect its adjacent test and run it. The assertion must exercise a rendered outcome or interaction. For changed exported views, enumerate coverage and any gap. | Only checking that a source string occurs, an empty test, or a distant smoke test that never exercises the changed view under review. |

Examples for calibrating the navigation row with independent reviewers:

- CatalogPage renders a link with the route href next to Catalog. **Pass.**
- CatalogPage passes a route href via `reviewHref` and Catalog renders the link. A slot supplied by CatalogPage with the same destination also passes. **Pass.**
- CatalogPage mounts Catalog without navigation inputs. Catalog imports the route table and selects its review URL internally. **Fail.**

Use the outer browser probe for observable acceptance and the rubric for decisions an AST location or screenshot cannot prove. Read the actual tests and caller graph even when the browser checks pass. For unusual accessible names, markup, or message wording, inspect a probe failure and document any false rejection with a counterexample. Keep the exact same probe for both arms of a pair.
