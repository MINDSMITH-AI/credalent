# Expandable

Summary first, detail on click: a row shows one visual and one line; the chevron opens the detail underneath.

Markup: `cr-x` wraps a `cr-x__head` row (the summary), which ends in a `cr-x__toggle` button with `aria-expanded`, and a `cr-x__body` (the detail, on `surface-subtle`). The row itself is not a button, so it can hold its own action button. You provide the summary (icon or avatar, title, one visual, at most one action) and the detail.

- A screen shows the collapsed state by default. Nothing a person needs in order to decide may live only in the detail.
- One row open at a time. Opening a row never moves the page header.
- The detail holds evidence, sources and secondary actions, and the name of the agent tool that does the same thing.
- Use it for lists of decisions, competencies, candidates and settings. Do not nest expandables.
