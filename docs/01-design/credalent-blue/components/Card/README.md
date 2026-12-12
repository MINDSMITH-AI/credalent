# Card

The ground for a group of related content: `surface`, a `border` hairline, `radius-card`, `shadow-1`.

- `.cr-card` alone clips its content; add `.cr-card__pad` for 24px padding, or use `.cr-card__head` (an `h2` and an optional Link) followed by `.cr-row` lines.
- `.cr-row` is a divider line with a hover; put the growing part in `.cr-row__main`.
- You provide the heading and content. Cards sit on `bg`, never on another tint; an assistant card swaps to `ai-bg` and `ai-border`.
