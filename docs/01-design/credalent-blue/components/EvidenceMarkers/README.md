# EvidenceMarkers

Two small marks that keep numbers honest: evidence strength, and the basis of a metric.

**Strength** (`cr-str`, three segments) says how strong the evidence behind a level is: Strong, Medium, Supporting, Claim only. It is drawn in `text` ink, not a status colour, so it is not read as pass or fail. Always followed by its word.

**Value basis** (`cr-basis` inside a neutral chip) says where a metric comes from: Observed (measured in this workspace), Baseline (borrowed benchmark), Projection (estimate), Not yet available. Every number on an impact or value dashboard carries one.

- Never show a projection in the same style as an observed number.
- A pilot target is a Projection until the pilot produces the observed value.
