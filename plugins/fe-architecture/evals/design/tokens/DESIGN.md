# Inbox visual language

## Colors

Use action for interactive affordances and ink for body text. The semantic action color follows ink in both modes.

<!-- token projection -->
```yaml
colors:
  light:
    ink: '#202630'
    paper: '#ffffff'
    action: '{colors.light.ink}'
  dark:
    ink: '#edf2f8'
    paper: '#1a2026'
    action: '{colors.dark.ink}'
```
<!-- end token projection -->
