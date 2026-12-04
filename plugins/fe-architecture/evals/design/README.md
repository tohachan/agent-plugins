# Using a design guide for a dense table

Use [the same prompt](prompt.md) and [rubric](rubric.md) in two separate clean copies of [the fixture](fixture). Keep [DESIGN.md](fixture/DESIGN.md) in the treatment package and set `settings.ui.designGuide` to that file. Remove `DESIGN.md` from the control package. Both packages contain the same public component signatures, runnable stories, profile modules, theme and agent instructions. Open a fresh agent session in each. The app serves static ES modules and requires no installation.

To check a returned implementation, point the script at the resulting application directory. Select an existing dependency root with Playwright and its matching local Chromium. It fulfills browser requests from that directory on a loopback URL.

```sh
FE_CHECK_DEPENDENCIES=/path/to/browser-workspace node assess.mjs /path/to/result
```

### Observed comparison

One paired run used Codex with gpt-6.2-astra, medium reasoning, the same UI skill and isolated configuration. Both sessions opened the skill, public Button and Status implementations and their story examples. The treatment opened the design guide. An independent Chromium run checked each patch.

| Observable | With project guide | Without guide |
| --- | --- | --- |
| Reuses both public components | Yes | Yes |
| Button variant and density | Small, framed | Small, framed |
| Reviewed status tone | Neutral, as specified | Signal |
| Keyboard changes first row and leaves second open | Pass | Pass |
| Pointer changes second row | Pass | Pass |
| Visible action and no horizontal overflow at 320 px | Pass | Pass |
| New fixed styling | 24 px button minimum height | 24 px button minimum height |

The public API and working examples answered which props, sizes, variants and states were available. Only the guide explained why a completed review had neutral emphasis. Both implementations used existing variants; neither required an extended API. Keep variant selection in the UI skill and link the product's decisions to real exports and stories. This pair provides a reason to keep the guide binding and no evidence that a separate design skill or a second machine-readable prop catalog would help here. Larger catalogs with ambiguous public exports need their own evaluation.
