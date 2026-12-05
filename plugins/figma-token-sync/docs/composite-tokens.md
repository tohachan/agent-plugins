# Composite tokens and italic type

Keep timing curves, stroke styles, gradients and borders in the profile’s `primitives` document. The compiler emits CSS custom properties and resolved CSS values in the TypeScript `tokens` map. The TypeScript `compositeTokens` map additionally exposes each original typed value and its alias references by theme and dotted token path. The compiler emits that map when the project contains these types.

A card can use a horizontal status ribbon, a solid outline and a hover transition:

```json
{
  "accent": { "$type": "color", "$description": "Status accent", "$value": { "colorSpace": "srgb", "components": [0, 0.5, 1], "alpha": 0.75 } },
  "edgeWidth": { "$type": "dimension", "$description": "Card border", "$value": { "value": 2, "unit": "px" } },
  "edge": { "$type": "border", "$description": "Card edge", "$value": { "width": "{edgeWidth}", "style": "solid", "color": "{accent}" } },
  "ribbon": { "$type": "gradient", "$description": "Status ribbon", "$value": [
    { "position": 0, "color": "{accent}" },
    { "position": 1, "color": { "colorSpace": "srgb", "components": [0, 0.5, 1], "alpha": 0 } }
  ] },
  "ease": { "$type": "cubicBezier", "$description": "Hover curve", "$value": [0.2, -0.1, 0.4, 1.2] },
  "easeHover": { "$type": "cubicBezier", "$description": "Card transition", "$value": "{ease}" }
}
```

```css
.card {
  border: var(--edge);
  background-image: var(--ribbon);
  transition: opacity 180ms var(--easeHover);
}
```

A timing curve takes four finite coordinates. The two x coordinates must fall in [0, 1]. CSS supports the eight named DTCG stroke styles. Custom dash arrays fall outside the supported subset. Linear gradients accept at least two explicitly ordered sRGB stops. Each color or numeric position may reference a token. Positions are clamped to [0, 1]; descending positions and nested lists of gradient stops receive a diagnostic. Direction is fixed at 90 degrees, from left to right. See the [DTCG format](https://www.designtokens.org/tr/2025.10/format/).

## Editable samples in Figma Desktop

Set `figma.sampleNamespace` to a stable string unique to this consumer in the test/design file. With this option, each gradient and solid border has a local editable rectangle identified by the namespace and canonical token path stored in its plugin data. Names of canvas layers can be edited. Copying a managed rectangle within the file duplicates its ownership mark and requires resolving the ambiguity before sync.

1. Run token `build`, `check` and `plan` with the consumer profile. Inspect the `gradient` and `border` entries in the recorded plan’s `styles` array. Each entry includes the concrete paint or stroke; existing samples include their node ID. Timing curves and standalone stroke styles appear in the code-only list.
2. Run token `push --file-key KEY` to create or update the samples. A gradient becomes one native linear fill; a border becomes one uniform inside solid stroke. Resolved sample values use the light palette. Paint fields on a sample are materialized. Canonical color, width, style and position references continue to drive the code output and subsequent pushes.
3. Edit the gradient stops, colors, transparency or border width in Figma. Run `pull --file-key KEY`, review the DTCG diff and generated outputs, and run the consumer checks. Unaffected field references survive. A field changed on the native layer imports as a literal in the corresponding composite. New imports from marked samples use an empty description; descriptions reside in code.
4. When a Figma variable changes on its own, its materialized rectangle can still show the previous paint. Read-only pull and replay retain the canonical field aliases, recording the observed paint temporarily under `sampleFallback` in the configured Figma extension. Run `sync --prefer figma --file-key KEY` to refresh those existing specimens and clear the fallback after read-back. The run records the scoped write in `sample-refresh-plan.json`. Concurrent literal edits to other stop or border fields are imported.
5. Run `sync --prefer decision --file-key KEY` to verify convergence. Recordings made with the same sample namespace support offline `replay diff|check|import`. Existing recordings without sample data can be used with profiles that omit this option.

Use the same `--project` and `--profile` on these commands as for regular token sync. Without a sample namespace the canvas composites remain available to the code compiler. Other gradient transforms, radial or multiple paints, externally bound sample paint fields and custom native stroke patterns require explicit reconciliation. The adapter preserves geometry and unrelated paint fields on existing samples.

## Italic text styles

Set `$extensions[figma.figmaExtension].fontStyle` to `"italic"` on an explicit DTCG typography composite. Here `figma.figmaExtension` denotes the extension namespace string in the consumer profile. For example, if that string is `"example.design"`, add `"$extensions": { "example.design": { "fontStyle": "italic" } }`. Leave the property absent for an upright face, or use `"normal"`. A whole-typography alias inherits its source face.

Normal token push selects an installed face by family, weight and slant. For example, a weight of 700 plus `italic` selects Bold Italic. The usual configured family fallbacks apply. A missing face stops the batch before local writes. Pull and replay restore the slant extension from the native face, and both CSS and TypeScript emit the matching font shorthand. Oblique faces and custom variation axes outside the supported named face receive the existing unsupported-style diagnostic.
