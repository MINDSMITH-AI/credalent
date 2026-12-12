# Nav

The app sidebar: the logo lockup, then groups of `.cr-nav__item` links under `.cr-eyebrow` captions, then the signed-in person.

- The current page takes `aria-current="page"` (`brand-subtle` ground, `brand-text` label). A count at the end is `.cr-count`.
- 224px wide (`sidebar-width`) on `surface`; it collapses below 1200px. It uses `border-inline-end`, so it mirrors in Arabic.
- You provide the groups, each link's 18px icon and label, and which is current.
