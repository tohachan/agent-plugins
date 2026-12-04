# Lab and field observation

The local Chromium probe runs the configured action in three controlled cold contexts and reports the median of the slowest observed interaction in each run. It also samples local paint, layout shifts and control lifetime. Name the browser, viewport, input action and statistic in the result. Compare matched conditions. A budget exceeded in this fixture is a reproducible regression signal.

Field Interaction to Next Paint (INP) describes responsiveness across real page visits and interactions. Evaluating a population commonly uses the 75th percentile of visit-level measurements. Three lab runs cannot produce that population or its device/network mix. A page without an observed interaction contributes no measured interaction latency. Report field coverage and sample count when making a field claim. [INP definition and field assessment](https://web.dev/articles/inp)

## One public action

For a save interaction, measure from the user's actual submit through the confirmation becoming visible. Record the outcome from the service and UI. Keep this end-to-end duration distinct from browser Event Timing, which covers input through presentation of the next frame. Exercise success, validation rejection and service failure against the local fixture.

| Proposed observation | Example | Owner and use |
| --- | --- | --- |
| Stable action and outcome | settings.save, rejected | The feature owns a short allowlist and defines what a completed action means. |
| Duration | Elapsed milliseconds from submit to visible feedback, plus optional browser interaction timing | The app instrumentation owner chooses the clock, sampling and aggregation. |
| Operational error | Service or transport error class, with an allowed route template | Operations owns cardinality, retention and access; omit submitted text, raw URL queries and credentials. |

An application with no field collector can still verify the local interaction and publish its test results. Adopt external telemetry only when the product has chosen coverage, ownership, consent and retention. The plugin's local checks do not send observations.
