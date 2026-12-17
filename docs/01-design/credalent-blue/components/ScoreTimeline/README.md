"How the score got here": the backed score over time, one step to pick for why.

- The chart and the step buttons share one scroller with fixed 104px columns, so each point sits over its step. A long history opens on its newest step.
- The line and step outlines are `score-fill`: this is the backed score only, never the claim range.
- Steps are real buttons with `aria-pressed`; the picked one fills with `panel`. The outline is a border inside the circle (not a ring), and the scroller has top padding, so nothing is clipped.
- Under the steps, the picked step's words: what changed and its source.
- The chart's accessible name lists the scores in order. No threshold line: Credalent draws no shortlist line.
