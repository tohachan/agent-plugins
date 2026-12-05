# Component geometry, states and bindings

The consumer's `figma-components.json` selects a rendered Storybook control and the local Figma master that represents it. The control projection uses one directly rendered text label and, if used, one flat monochrome inline SVG. The master exposes an editable `Label` property. A paired `iconStoryId` can also expose `Show icon` when the alternate story grows by exactly the icon's extent plus the gap.

## Layout and decoration

| Storybook rendering | Editable Figma fields |
| --- | --- |
| Single-line LTR flex row or column, no wrapping, horizontal writing mode | Horizontal or vertical Auto Layout. Start, center and end map independently on the primary and counter axes. |
| Bounding box, four pixel paddings, active-axis gap | A fixed-size column, or a row that hugs content with the captured minimum width. An optional icon uses primary-axis hug with a minimum equal to the base size. Separate side paddings survive capture. Bind a symmetric pair through `padX` or `padY`. |
| Uniform solid border with equal corner radii | Inside stroke, included in Auto Layout. The stroke width, RGB and opacity compare together as `border`. |
| One outer CSS box shadow | Native drop shadow with offset, radius, spread, RGB and opacity. Nonzero spread requires a clipped master with visible fill and no outside outline. |
| Solid CSS outline with a nonnegative pixel offset | A managed, absolutely positioned rectangle named `Focus outline`, with an outside stroke. Its offset surrounds the parent and participates in comparison independently of its border. |
| Component opacity | A FLOAT variable stores a percentage (0–100). Native node opacity and measured CSS opacity use 0–1. Value and binding ID are compared independently. |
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

## Bind a control’s opacity

Use a canonical number token, for example `72`, with the Figma scope `OPACITY`. Figma interprets the bound FLOAT as a percentage. Assign `bindings.opacity: ["Alpha", "muted"]` to the control. Map each selectable percentage token under `appearance.numberVariables`, for example `{"Alpha":{"muted":"--alpha-muted","faint":"--alpha-faint"}}`. A component uses `opacity: calc(var(--alpha-muted) / 100)`. Synchronize tokens before the components. An edit from 72 to 54 changes the bound native node from 0.72 to 0.54. Rebinding to a different token of the same value yields only `opacity.binding`. Figma-first import retains a mapped rebind as a CSS variable calculation and a detached opacity as a unitless literal.

## Compose a card from keyed layers

A standalone master can describe a transparent card header with two text elements and a nested local badge. The browser measures the fixed box of each selected element relative to the header. This supports a grid as well as a flex layout at the selected story viewport. Give each layer a persistent key and a selector matching exactly one descendant.

```json
{
  "key": "delivery",
  "name": "Delivery header",
  "storyId": "delivery--header",
  "selector": ".delivery-header",
  "cssSelector": ".delivery-header",
  "font": { "family": "Inter", "style": "Regular" },
  "layers": [
    { "key": "title", "kind": "text", "selector": "[data-slot=card-title]", "font": { "family": "Inter", "style": "Medium" } },
    { "key": "description", "kind": "text", "selector": "[data-slot=card-description]" },
    { "key": "status", "kind": "instance", "selector": "[data-slot=badge]", "componentKey": "badge" }
  ]
}
```

Add the standalone `badge` control and its own story to the same profile. Render the badge in both stories with the same appearance. The composition can supply its own label. Capture checks the child’s rendered appearance against its standalone story. Push creates a native instance of that local master, addresses the two native text nodes by key, and records their IDs. On later pushes the adapter updates those nodes in place. The instance’s `Label` property and bounding box belong to the composition. Other instance overrides and unmarked Figma children remain designer-owned. A changed main-component link or ambiguous managed layer requires explicit reconciliation.

Enable the standard `appearance` state/CSS/build configuration. Import the generated CSS in the application and Storybook. Read the optional per-layer copy from the state JSON when rendering the operational component. For example:

```tsx
const copy = appearance.delivery?.layers
return (
  <CardHeader className="delivery-header">
    <CardTitle>{copy?.title?.text ?? 'Delivery'}</CardTitle>
    <CardDescription>{copy?.description?.text ?? 'Arrives Friday.'}</CardDescription>
    <CardAction><Badge>{copy?.status?.text ?? 'Ready'}</Badge></CardAction>
  </CardHeader>
)
```

Run component `build`, build the static Storybook, then run `capture`, `compare` and `sync --prefer code` for the initial publication. Edit the helper text, its solid color, or the instance’s Label in Figma and run `sync --prefer figma`. The CLI updates state and CSS, rebuilds Storybook and compares the rendered card. If the consumer does not use the imported copy, verification restores the original files. Typography size and pixel line-height changes also require the browser layout to reproduce the measured boxes. Geometry, font-face changes and child order belong in the component source. Use nonoverlapping layer boxes. Text uses one unwrapped left-aligned line. The composition surface and intermediate wrappers must be transparent and undecorated. The nested control can use the ordinary control styles. The first projection accepts standalone local targets and one level of instances.
