# Field

Form fields: a visible label above, a 44px control, help text below, and errors that say how to fix the problem.

Classes: `cr-field` wraps `label` + `cr-input` (input, select, textarea) + `cr-help` or `cr-error`. `cr-check` for checkboxes and radios. `cr-drop` for file upload. You provide the label, the control, and help text when the format is not obvious.

- Labels are always visible; placeholders are examples only ("Optional", "name@example.com").
- Field edges use `field-border` (3:1). Invalid fields get an `err-text` edge, `aria-invalid`, and an error line with an icon: say what to enter, not what went wrong.
- One column on mobile; two at most on desktop. Group long forms into steps of five to seven fields.
- Validate on blur or submit, never on each keystroke. Keep what the person typed.

## Forms

The one rule for every form in the recruiter app and the operator console is written in [DESIGN.md](../../../../../DESIGN.md) (Forms). Where this design system and DESIGN.md differ, AGENTS.md wins, then the design system.
