# Credalent Blue

The design system's own guide, copied from the Credalent Blue design system (claude.ai design system artifact, 12 Dec 2026). Its values live in [`packages/tokens/src/tokens.json`](../../packages/tokens/src/tokens.json); [DESIGN.md](../../DESIGN.md) holds the product rules built on it, and [ADR-024](../adr/ADR-024-credalent-blue-design-system.md) the decision and its deviations. When the design system changes, re-copy this file in the same PR.

Credalent is evidence intelligence for hiring: it shows the work behind every score. This is **Credalent Blue**: a cobalt brand on cool paper, a fixed visual grammar for evidence, and one layer of colour that a client workspace may retheme.

## Principles

- **Evidence looks the same everywhere.** Solid `score-fill` means backed by evidence, the `claim-a` / `claim-b` hatch means it rests on a claim, the empty `score-track` means unknown. Score, Ring and Mix all use this grammar, in every theme and every workspace. Word the legend "Backed by evidence", "Rests on a claim", "Unknown".
- **The highlight is for cited facts.** `hl` with `hl-text` goes behind the words a source supports (Highlight) and nowhere else.
- **Brand is fixed, action is themed.** `brand` cobalt is the logo, the score fill and selected data, and is never rethemed per client. Primary buttons, links and focus accents use the `action` tokens; a white-label workspace overrides those (presets `accent-teal`, `accent-ink`, `accent-mulberry`, `accent-amber`, with `on-accent` text) and must keep 4.5:1.
- **Violet means the assistant.** `ai-bg`, `ai-text` and `ai-border` mark what Credalent's assistant suggests (Agent, the ai Chip and Note) and nothing else.
- **Red is rare.** `err` is for a broken workflow or a contradiction, never for a weak candidate. A claim awaiting validation is `warn`; verified is `ok`.
- **Every number says where it came from.** A metric carries a Basis: Observed, Baseline, Projection or Not yet available.
- **Preview, then confirm.** A change proposed by the assistant or an agent is shown as current beside proposed (Dialog) and waits for the person.

## Voice

- Plain, calm, sentence case. Lead with what is ready: "9 decisions are ready. Everything else is moving on its own."
- When something fails, say what is safe: "Evidence requests are queued, not lost." "Scores are not affected." "Nothing is sent until you confirm."
- Buttons start with a verb: "Review decision pack", "Request evidence", "Add CVs". Links name the destination: "All 22 tasks".
- Speak to the person as "you"; greet by first name on the desk only. No exclamation marks, no emoji.
- Fixed words: "workspace", "decision pack", "evidence request", "claim", "scorecard", "Members", "Live jobs".
- Figures are tabular. Currency before the amount with two decimals ("AED 1,900.50"); dates as "12 Dec 2026". Sample data is fictional and every email ends in `@example.com`.

## Colour

- Pages sit on `bg`; cards, the sidebar and the top bar on `surface`; table headers, hover rows and neutral chips on `surface-subtle`; dialogs and popovers on `surface-raised`. Do not put body text straight on a second tint.
- Text is `text`, secondary `text-2`, metadata `text-3`. Links and the active nav label are `brand-text` (or `action-text` on client-branded pages).
- `border` is a decorative hairline, `border-strong` edges secondary buttons, and `field-border` edges inputs and checkboxes because it holds 3:1.
- The ink `panel` (with `on-panel`, `on-panel-2`) is for the website hero, the sign-in panel and the candidate portfolio header. `brand-mint` appears only as the logo tick, the panel eyebrow and cover accents; it is not a text colour on light grounds.
- Charts use `data-blue`, `data-teal`, `data-violet`, `data-amber`, `data-muted` in that order. `data-amber` and `data-muted` are low contrast on light surfaces: always label them.
- Two themes, `light` and `dark`, set by `data-theme`. Focus is a 3px solid `focus` ring, offset 2px, on every control.

## Type

- One family, `sans` (Inter, then IBM Plex Sans Arabic for Arabic). `mono` (JetBrains Mono) is for the `source` style: citations, tool names and system records.
- `display` and `display-2` are for the website hero and sign-in only. In the app: `title` once per page, `heading` for cards and sections, `card-title` for rows, `body` for text, `label` for buttons and field labels, `meta` for metadata, `chip` in chips, `eyebrow` (uppercase, tracked) for section caps. `metric` is the one number on a Kpi card.
- Headings are bold with tight negative tracking; body is regular. Only two weights ship: 400 and 700. `meta` (13px) is the smallest running text.

## Layout and shape

- Spacing steps `space-1` to `space-12` (4 to 48px): `space-5` between cards, `space-6` inside cards, `space-9` as the page gutter.
- Radii: `radius-tag` 7 for chips, `radius-control` 10 for buttons and inputs, `radius-card` 17, `radius-dialog` 20, `radius-full` for avatars and score bars.
- Shadows are faint and blue-tinted: `shadow-1` on cards (the border does the work), `shadow-action` under the primary button, `shadow-pop` for dialogs, `shadow-float` for marketing cards only. Dark theme drops the resting shadows.
- Controls are 44px (`control-standard`), 36px only in dense tables with a fine pointer, 52px for website calls to action. Hover and state changes take `motion-duration` and stop under reduced motion.
- The app shell is the Nav (`sidebar-width`), the Topbar (`topbar-height`) and a page with a head (title, one-line summary, actions) above cards in `.cr-g2`, `.cr-g3`, `.cr-g4` or `.cr-split` grids. Use logical properties so layouts mirror in Arabic.
- Lists of records use the Table pattern: a head with the count, filters and one create action, then `.cr-table` in a Card. The interviews calendar is FullCalendar wrapped in `.cr-fc`, configured as the Calendar component says; never hand-build an interactive calendar.

## Iconography

- Line icons on a 24 grid, `stroke="currentColor"`, width 2, round caps and joins, inline SVG, `aria-hidden` beside a label: 18px in navigation and tiles, 16px in buttons, 14px in chips, 12px in tool tags.
- There is no icon file set; the icons live in the screens and the component previews. Most match the Lucide set, with a few drawn for Credalent (decision pack, competency library, scoring quality, the verified hexagon, the tool spark). Add new ones from Lucide at stroke 2; no filled icons, no emoji.

## Logo

- Use `credalent-mark.svg` from Logos as the Lockup component shows. Its cobalt, white and mint are fixed in every theme and workspace.
