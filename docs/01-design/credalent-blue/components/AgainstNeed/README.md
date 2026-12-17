"Against what the job needs": a candidate's level on each competency beside what the job asks for. A radar by default; an icon button switches to level bars.

| Meaning                  | Drawing                                                                        |
| ------------------------ | ------------------------------------------------------------------------------ |
| Covered by evidence      | light success green (`ok-border`) with a visible `ok-text` outline             |
| What the job needs       | cobalt (`score-fill`): a line with square points on the radar, a tick on a bar |
| Claimed, not yet checked | the claim hatch with a dashed or `claim-b` edge, never green; counts zero      |

- **This is the one place where covered is green.** Everywhere else the backed part of a score is cobalt.
- A claim never draws over the covered shape.
- Every axis and bar has a text equivalent: "Cost and reliability: proven 1, claimed 4, job needs 2". The key names all three marks, so colour is never alone.
- Bars carry a chip: Meets target, Below target, Claim only or Not inspected yet.
