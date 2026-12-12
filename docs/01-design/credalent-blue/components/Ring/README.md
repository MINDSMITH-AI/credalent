# Ring

A candidate's overall score as a ring. The solid arc is backed by evidence; the dotted arc is what still rests on claims; the track is unknown.

- `.cr-ring` wraps an SVG with three circle classes: `.t` track, `.f` backed arc (set `stroke-dasharray` to the arc length and the circumference), `.c` one short dash per claim point after the arc. `.cr-ring__in` holds the number and a one-word caption.
- Sizes in use: 128px on a profile header, 112px on a summary card, 64px inline (number only).
- Pair it with Stat for "Up to 85 if the claim holds". You provide the backed score, the upper bound and an `aria-label`.
