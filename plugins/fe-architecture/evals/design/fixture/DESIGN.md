# Review inbox design

## Layout

The inbox is a dense work queue. A secondary row action uses the **small framed** button, matching the visible boundary of static table cells. Keep its short verb label visible at narrow widths. The ordinary and quiet buttons shown in the component catalog have other uses.

## Components

Use the [public Button and Status](ui/index.js) and the [runnable variants](ui/components.stories.js). A completed review uses **neutral** status text. Reserve the signal tone for exceptions that require intervention. Use the existing body typography and semantic colors. A review action changes text in place without an animation. Use sentence case and a short past-tense status. Document a new exception here only if it changes that rule across the product.
