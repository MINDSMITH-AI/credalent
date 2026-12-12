# Mix

How a set of scores splits into backed, claim and unknown, in one bar. `.cr-mix` with `<b>` (backed), `<i>` (claim, hatched) and `<u>` (unknown); set each segment's `flex` to its count.

- Always show the legend the first time it appears on a page: `.cr-key`, `.cr-key--claim`, `.cr-key--none`, worded "Backed by evidence", "Rests on a claim", "Unknown".
- You provide the three counts and an `aria-label` with them.
