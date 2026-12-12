# Field

A labelled control. `.cr-field` stacks a `<label>`, a `.cr-input` (input, select or textarea) and an optional `.cr-help` or `.cr-error` line.

- The edge is `field-border`, which holds 3:1 on `surface` and `bg`. An invalid control takes `aria-invalid="true"` and an `.cr-error` line with an icon: say how to fix it.
- `.cr-check` is a 44px row for a checkbox and its label. `.cr-drop` is the dashed drop zone for uploading CVs and evidence.
- You provide the label, the control with its `id`, and help or error text. Labels are always visible.
