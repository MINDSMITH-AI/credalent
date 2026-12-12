# Button

The way to act. `.cr-btn` on a `<button>` or `<a>`.

- `.cr-btn--primary` is the one main action of a view. It fills with `action`, the theme layer, so a white-label workspace recolours it; never bind it to `brand`.
- Default (no modifier) is secondary; `.cr-btn--ghost` is for Cancel and icon-only buttons (give those an `aria-label`).
- `.cr-btn--sm` (36px) only in dense tables and toolbars; it grows to 44px on touch. `.cr-btn--lg` (52px) on the website and sign-in.
- You provide a verb-first label ("Review decision pack", "Request evidence") and optionally a 16px icon, before the label or an arrow after it.
