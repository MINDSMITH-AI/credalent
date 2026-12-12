# Score

The Credalent score: the part backed by evidence is solid, the part that still rests on a claim is striped, the rest is empty.

Markup: `<span class="cr-score" role="img" aria-label="…"><b style="width:72%"></b><i style="width:13%"></i></span>`. You provide the backed score and the ceiling if open claims hold. The accessible name is always "N of 100 backed by evidence, up to M if claims hold".

- The headline number is the backed score only. The ceiling is words beside it: "Up to 85 if the claim holds".
- The solid fill is `score-fill` and the hatch is `claim-a`/`claim-b` in every theme, including client themes. Never the workspace accent, never traffic-light colours.
- A claim counts zero until checked. Never round the stripes into the solid part.
- Use the same bar at 8px for competency levels (see CompetencyRow).
