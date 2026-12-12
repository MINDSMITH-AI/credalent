# Expandable

A task or record row that shows its summary first and its detail on click. `.cr-x` holds a `.cr-x__head` (Tile, title and meta, one action, the `.cr-x__toggle`) and, when open, a `.cr-x__body` on `surface-subtle`.

- The toggle is a 44px button with `aria-expanded` and an `aria-label`; the chevron turns when open.
- One action per row, a Button or a Link. The body holds the evidence behind the summary: a Ring, a Highlight, a Chain, a Note.
- You provide the summary, the action and the body. Open one at a time.
