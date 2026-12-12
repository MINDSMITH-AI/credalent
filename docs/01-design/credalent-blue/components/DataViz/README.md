# DataViz

The charts Credalent uses instead of paragraphs: score ring, evidence mix bar, before/now/target bars and the stage pipeline.

- **Score ring** (`cr-ring`): the solid arc is the backed score, the short ticks after it are the part resting on a claim. The number in the middle is always the backed score. Teal (`.ok`) only for a completed, verified set. You provide backed, claim and a one-word caption.
- **Evidence mix** (`cr-mix`): one bar with three parts in fixed order: backed (`b`), claim (`i`), unknown (`u`). Always followed by the three-part key (`cr-key`) the first time it appears on a page.
- **Bars** (`cr-vbar`): at most four bars. Past values are `score-track`, the current value is `score-fill`, a target is an outline. Each bar carries its number above and its label below.
- **Pipeline** (`cr-pipe`): stages left to right with a count each; the stage that needs attention is tinted `brand-subtle`.

Rules: no chart without direct labels; no legends placed away from the chart; no trend sparklines unless the trend is the message; charts use `score-fill`, the claim hatch and `score-track` first, and reach for `data-teal`, `data-violet`, `data-amber` only for a third series.
