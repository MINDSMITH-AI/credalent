# Mobile, right-to-left, email and print

## Mobile

- The candidate journey is designed at 390px first. One column, `space-4` gutters, 44px controls, the primary button full width at the bottom of the step.
- KPI cards go four, two, one. Tables become cards: identifier first, then label and value pairs.
- The sidebar becomes a bottom sheet behind a menu button; dialogs become bottom sheets.
- `title` drops to 26px and `display` to 40px below 768px. Nothing else in the scale changes.

## Right-to-left

- Set `dir="rtl"` on the root; the components use logical properties, so the sidebar, row order and alignments mirror.
- Arrows and chevrons flip. Score bars fill from the right. Numbers, source lines and Latin names stay left-to-right.
- Arabic uses IBM Plex Sans Arabic in 400 and 700, with no letter-spacing and line-height 1.7 for body text.

## Email

- 600px single column, table layout, inline styles, literal light-theme values compiled from the tokens. Fallback font Arial.
- One headline, one primary button, one highlight at most. See EmailLayout.

## Print and PDF

- A4, 15mm margins, `surface` ground, hairlines kept, shadows removed.
- Score bars and the hatch print with `print-color-adjust: exact`. Links print their label, not the URL, except source citations.
