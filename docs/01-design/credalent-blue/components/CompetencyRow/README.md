# CompetencyRow

One competency from the role's rubric, with its supported level, its state in words, and a way into the evidence.

You provide: the competency name as agreed with the hiring team, the level bar (a `cr-score`), one chip, and a link to its sources. Optionally a weight ("Weight 20% · mandatory") under the name in `meta`.

- Three states only: "Meets target" (teal), "Claim only" (amber, striped bar), "Unassessed" (neutral, empty bar). Below-target with evidence reads "Below target" in neutral with a solid partial bar.
- Order rows by rubric weight, not by score.
- Always close the list with the one-line legend.
- The row opens the evidence for that competency; the chevron is the affordance.
