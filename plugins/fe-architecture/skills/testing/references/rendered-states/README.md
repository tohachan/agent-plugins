# Review a rendered component

Use the design guide to choose a component, variant and state. Render the actual implementation in an isolated story or route with fixed data, viewport, density, browser build, locale and theme. Wait for local fonts and disable animation. Record the reference and approved differences when reviewing a new design. A screenshot assertion then compares future browser renders with the accepted browser image.

The [Chromium fixture](catalog.spec.mjs) exercises a compact trigger at 390 × 844 and DPR 1. Its approved crop contains only CSS geometry so platform font rasterization cannot change it. For typography in a consumer story, use the same local font files and OS image for recording and comparison. The fixture separately checks keyboard focus after Escape, rendered text contrast with axe and the computed direction for a configured RTL locale.

Run the positive fixture from the directory that owns the locked Playwright and axe-core dependencies, substituting the path to this configuration:

```sh
npm exec -- playwright test --config=path/to/rendered-states/playwright.config.mjs
```

Screenshots are read-only during ordinary tests. To propose an intentional change, capture the affected state with the same browser and platform. Inspect the old, new and diff images and the implementation change, then review the refreshed baseline in the same pull request:

```sh
npm exec -- playwright test --config=path/to/rendered-states/playwright.config.mjs --grep='approved compact trigger' --update-snapshots=all
git diff --stat -- path/to/rendered-states/approved
```

The [negative controls](../rendered-states.test.mjs) exercise an altered fill with correct focus, then correct geometry with broken focus, low contrast and incorrect text direction. For a Storybook consumer keep its interaction and addon-a11y checks enabled across the relevant states. JSX lint covers static semantics, axe evaluates rendered rules, and keyboard tests exercise the actual focus sequence. A screenshot or a checked token pair alone cannot establish those behaviors.
