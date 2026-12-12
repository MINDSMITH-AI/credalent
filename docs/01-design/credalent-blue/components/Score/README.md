# Score

A score bar that shows its uncertainty. `.cr-score` with `<b style="width:N%">` for the part backed by evidence and an optional `<i style="width:M%">` for the part that rests on a claim (hatched).

- The fill is `score-fill`, fixed in every theme: never the workspace accent, never a status colour.
- Give it `role="img"` and an `aria-label` that says both numbers: "70 of 100 backed by evidence, up to 85 if claims hold".
- You provide the backed score and the claim range. The empty track means unknown.
