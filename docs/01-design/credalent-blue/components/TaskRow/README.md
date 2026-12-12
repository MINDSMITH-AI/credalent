# TaskRow

A short queue of things to do, one action each: the pattern the recruiter desk opens on.

You provide, per row: an icon tile, a title that starts with a verb, one line of context, and one button.

- Only the first row's button is primary. The list is ordered by what unblocks a hiring decision soonest.
- Show at most five rows, then a link to the full list with its count.
- A red tile means something is broken (a bounced email, a failed import). Never use red for "overdue".
- Rows are 44px touch targets at minimum; the whole row is not a link, the button is.
