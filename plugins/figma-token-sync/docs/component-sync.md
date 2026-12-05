# Component geometry, states and bindings

The consumer's `figma-components.json` selects a rendered Storybook control and the local Figma master that represents it. Keep one directly rendered text label and, if used, one flat monochrome inline SVG. The master exposes an editable `Label` property. A paired `iconStoryId` can also expose `Show icon` when the alternate story grows by exactly the icon's extent plus the gap.

## Layout and decoration

| Storybook rendering | Editable Figma fields |
| --- | --- |
| Single-line LTR flex row or column, no wrapping, horizontal writing mode | Horizontal or vertical Auto Layout. Start, center and end map independently on the primary and counter axes. |
| Bounding box, four pixel paddings, active-axis gap | A fixed-size column, or a row that hugs content with the captured minimum width. An optional icon uses primary-axis hug with a minimum equal to the base size. Separate side paddings survive capture. Bind a symmetric pair through `padX` or `padY`. |
| Uniform solid border with equal corner radii | Inside stroke, included in Auto Layout. The stroke width, RGB and opacity compare together as `border`. |
| One outer CSS box shadow | Native drop shadow with offset, radius, spread, RGB and opacity. Nonzero spread requires a clipped master with visible fill and no outside outline. |
| Solid CSS outline with a nonnegative pixel offset | A managed, absolutely positioned rectangle named `Focus outline`, with an outside stroke. Its offset surrounds the parent and participates in comparison independently of its border. |
| Pixel text line height | Native text node line height. A profiled FLOAT variable binds directly to that text field. |

Capture reports unsupported wrapping, reversed axes, space distribution, stretch, mixed borders, unequal radii, negative outline offsets, gradients and layered or inset shadows. A Figma master with additional unmanaged children, a linked stroke/effect style or a bound decoration requires reconciliation before writing. Generated pseudo-elements, SVG margins and individually positioned icons are reported during capture.

## Capture interaction states in each theme

An operational button can use the following component-level fragment. Adjust the theme selectors to the preview decorator. Match the selectors to the actual application CSS, including a disabled story arg when needed.

```json
{
  "selector": "button",
  "cssSelector": ".action",
  "bindings": {
    "lineHeight": ["primitives", "text/leading"]
  },
  "variants": {
    "themes": [
      { "value": "light", "selector": "[data-theme=light]" },
      { "value": "dark", "selector": "[data-theme=dark]" }
    ],
    "states": [
      { "value": "default", "selector": ":not(:hover):not(:focus-visible):not(:active):enabled" },
      { "value": "hover", "selector": ":hover:not(:active):enabled" },
      { "value": "focus-visible", "selector": ":focus-visible:enabled" },
      { "value": "active", "selector": ":active:enabled" },
      { "value": "disabled", "selector": ":disabled", "args": "disabled:true" }
    ]
  }
}
```

Capture navigates by Tab until the button receives keyboard focus, or holds the primary pointer button down to measure the active state. It checks the target selector and waits for finite CSS transitions. Each theme, state and size combination becomes a separately editable native master in a component set.

## Publish and import

1. Synchronize the component's tokens first. Ensure each `bindings.lineHeight` pair resolves to the measured pixel value in the selected collection mode. Build the consumer's static Storybook and run component `capture` and `compare`.
2. For an initial publication or intentional code edit, run component `sync --prefer code --file-key KEY`. A subsequent `compare` checks native geometry, paint, text metrics and variable identities; repeating the same push should report unchanged masters.
3. After editing a Figma master, run `compare`. A rebind to a different variable with the same pixel value reports `lineHeight.binding`. Detaching and changing the measured value reports both `lineHeight.binding` and `lineHeight`. A changed unit appears separately as `lineHeight.unit`.
4. For a Figma-to-code import, map selectable line-height tokens in the profile's top-level `appearance.dimensionVariables`, for example `{"primitives":{"text/leading":"--text-leading","text/leading-large":"--text-leading-large"}}`. Use CSS properties from the consumer's token build. Component `sync --prefer figma --file-key KEY` writes mapped rebinds as CSS variable references. A detachment stores the literal and a variant-specific null binding override. It then rebuilds Storybook and verifies by recapturing the real controls against the master. The CLI restores the previous appearance files if verification fails.

Use the consumer's wrappers and final verification gates from its README. [Component profile schema](../profiles/components.schema.json) · [Full sync sequence](../README.md#on-demand-sync-and-conflict-preference)

## Components backed by published aliases

A component binding always names a local variable. If that variable aliases a published color or dimension, preflight follows the reachable aliases by ID using read-only Plugin API lookups. The native fill or text property keeps the local variable ID. An inaccessible library, missing value or cycle blocks the write and identifies the binding.

By default, capture models resolve published variables in each library collection’s default mode. Configure a component’s `libraryModes` as a map of published collection keys to mode names, for example `{"published-scale-key":"Night"}`. A `variants.themes[]` entry can override the component mapping for its theme. These declarations belong to `figma-components.json`. Keep them consistent with the corresponding role mappings in the token profile’s `figma.libraryModes`. Compare checks the selected mode on the native master, and a code-side push can apply that selection to the local master.
