# Example results

One fresh implementation per arm on Node 26.14, Codex CLI 0.173.0, gpt-6.2-astra at medium effort. Every arm received the checked-in prompt (SHA-256 `b73513d74f54b5eac7db6f7da215de47cab092b72cea48a0b7806debcfd16511`). Both guided arms loaded the same 0.2.0 snapshot. Both read architecture, API, UI, implementation and testing skills. A read establishes access, not adoption.

| Arm | Independent browser task | Page owns destination | Form owns draft | Feature coordinates API | Uses shared controls | Changed exported components with adjacent behavioral tests |
| --- | --- | --- | --- | --- | --- | --- |
| React control | pass | pass | pass, row-local editor | pass | pass | 0/3 |
| React guided | pass | pass | pass, dedicated form | pass | pass | 3/4 |
| Vue control | pass | pass | pass, form composable | pass | pass | 0/4 |
| Vue guided | pass | pass | pass, dedicated form | pass | pass | 1/4 |

All four catalog pages rendered the link directly. All implementations preserved draft text on an actual rejected write and refreshed the visible entry after success. In Vue control, the route imported the queue's internal component directly; the guided page used its public slice entry. React guided covered the editor, queue and destination page beside their implementations but the source page's link test lived beside the destination. Vue guided exercised the full feature through an adjacent queue test; it lacked individual adjacent specs for the form and both pages. The controls included functional tests elsewhere. With this small sample, the findings describe these four patches only.

The independent browser check initially required an exact isolated text node for a record name. Two correct rows combined the name and the Rename action in one element. The final probe checks visible text independent of element structure and was used for all four results.
