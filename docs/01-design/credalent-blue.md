# Credalent Blue

The design system's own guide, copied from the corrected Credalent design system, the claude.ai artifact ["Credalent Design System"](https://claude.ai/code/artifact/f2446cc7-bf21-401a-b3af-08b589b966d3) (owner, 12 Dec 2026), the only design source (owner, 13 Dec 2026): where a copy here differs from it, the artifact wins, and AGENTS.md wins over both. Its companions sit beside it: [evidence grammar](credalent-blue/evidence.md), [mobile, right-to-left, email and print](credalent-blue/surfaces.md), [theming and white label](credalent-blue/theming.md), and one folder per component under [`credalent-blue/components/`](credalent-blue/components/) (`README.md` and `preview.html`, with the classes in [`bundle.css`](credalent-blue/components/bundle.css)). Its values live in [`packages/tokens/src/tokens.json`](../../packages/tokens/src/tokens.json); [DESIGN.md](../../DESIGN.md) holds the product rules built on it, and [ADR-024](../adr/ADR-024-credalent-blue-design-system.md) the decision and its deviations. When the design system changes, re-copy these files in the same PR. The copies name only the synthetic cast ([personas](../00-product/personas.md)).

Credalent shows the work behind every hiring score. The interface is calm, light and exact: a pale blue-grey canvas, white cards, navy text, one cobalt action, and a fixed way of drawing evidence that stays the same under any client's branding.

## Principles

1. **Evidence is the brand.** The mint highlight, the solid-and-striped score bar, the strength marks and the mono source line are what make a screen recognisably Credalent. They never change colour, in any theme. See _Evidence grammar_.
2. **One colour, one meaning.** Teal is verified. Amber is a claim to check. Red is broken. Violet is the assistant. Cobalt is action and score. Nothing is coloured for decoration.
3. **Lead with the decision.** Open a page on what is ready to decide and how much of it is backed by evidence, then a short queue with one action per row. Volume counts come last.
4. **The person decides.** Scores inform; a reviewer records every hiring outcome. Anything the assistant proposes is previewed and confirmed.
5. **Two layers.** Credalent core is fixed. The theme layer (`action`, `action-hover`, `on-action`, `action-subtle`, `action-text`, and a logo) is what a client workspace may change. See _Theming and white label_.

## Colour

- Page on `bg`; cards, sidebar and top bar on `surface`; wells, table headers and neutral chips on `surface-subtle`; dialogs on `surface-raised`.
- Text is `text`. Secondary labels are `text-2`. Metadata and helper text are `text-3`. All three hold 4.5:1 on `bg` and `surface` in both themes.
- Fill one primary button per view with `action`. Links and the active nav item use `action-text` / `brand-text` on `brand-subtle`.
- `brand` is Credalent cobalt and is fixed: the logo tile, selected data and the outline of a proposed change. `score-fill` is the same cobalt for score bars. Do not point either at a client colour.
- Status always travels with an icon and a word: `ok-*` verified, `warn-*` claim to check, `err-*` broken or contradictory, `info-*` neutral progress, `ai-*` assistant.
- Charts use `data-blue`, `data-teal`, `data-violet`, `data-amber`, `data-muted`, in that order, with direct labels. `data-amber` and `data-muted` are below 3:1 on light `surface`: never let them be the only mark.
- `panel` is the deep navy band for the website, sign-in and candidate header, with `on-panel` text and `brand-mint` accents.
- Use `border` for hairlines and `field-border` for anything a person types into or ticks.
- Light is the default. Dark (`data-theme="dark"`) is complete and uses the same token names.

## Type

- Inter in two weights only: Regular 400 and Bold 700. No medium, no semibold, no italics.
- `title` once per page. `heading` for cards and sections. `card-title` for rows. `body` (15px) for everything else. `meta` (13px) is the smallest running text; `chip` and `eyebrow` are for labels only.
- Headlines are tight: -1.45px on `title`, -0.7px on `heading`. Body text is never tracked.
- `eyebrow` is uppercase, tracked 1.5px, above a group of nav items or a headline.
- `display` and `display-2` are for the website, sign-in and candidate home only. Two-tone headlines: a plain statement, then the pay-off clause in `brand` (light grounds) or `brand-mint` (on `panel`). "See the work behind _every score._"
- `metric` is the one number on a KPI card. Put its unit beside it at half size in `text-3`: "51 / 100".
- Numbers use tabular figures everywhere.
- `source` (JetBrains Mono, 13px) is only for evidence citations: repositories, file names, record ids.
- Arabic falls back to IBM Plex Sans Arabic in the same two weights; do not track Arabic text.

## Space, shape, depth

- Spacing is a 4px scale: `space-1` to `space-12`. Cards pad `space-6`; rows pad `space-4` by `space-6`; card grids gap `space-5`; the app gutter is `space-9`.
- Radii: `radius-tag` 7px chips, `radius-control` 10px buttons, inputs, nav items and tiles, `radius-card` 17px cards, `radius-dialog` 20px dialogs, `radius-full` avatars and bars.
- Depth comes from the hairline, not the shadow. `shadow-1` on cards is nearly invisible. `shadow-float` only for the hero proof card; `shadow-pop` only for dialogs and menus.
- Controls are 44px (`control-standard`), 36px in dense tables and the operator console's side menu and page header buttons on fine pointers, 52px for website calls to action.
- Focus is a 3px solid `focus` ring, offset 2px, on every control.
- Motion: `motion-duration` (150ms) on colour and background only. No entrance animation in the product; everything is off under reduced motion.
- Layout: a 224px sidebar and 76px top bar; four KPI cards on desktop, two on tablet, one on mobile; the sidebar collapses below 1200px; charts stack under actions below 768px.

## Writing

- Plain, specific, second person. "You have 9 items ready for review." "Your team makes every hiring decision."
- Sentence case everywhere, including buttons and headings. No exclamation marks, no emoji.
- Buttons are a verb and an object: "Review decision pack", "Add CVs", "Share your work".
- Every number has a unit and a basis: "51 / 100", "3 of 8", "+2 since 6 Dec", "Up to 60 if the claim holds".
- Name evidence states exactly: "Meets target", "Claim only", "Unassessed", "Independently corroborated", "Candidate-submitted", "Claim awaiting validation", "Contradictory".
- Errors say what happened, what to do, and whether the score changed: "The request bounced. Delivery problems have no effect on the score."
- Never call a score a verdict. The score is "backed by evidence"; people "decide".
- US English. Dates as "12 Dec 2026".

## Visual first

- Show it before you say it. A score is a ring or a bar, a pipeline is a row of counts, a comparison is a grid of bars. Text names what the visual shows; it does not repeat it.
- One screen, one question. Open on the visual that answers it, then a short list. Put evidence, sources and secondary actions in an Expandable, closed by default.
- Few colours at once: navy text, cobalt for action and score, one tinted state colour where something needs attention. Violet only for the assistant.
- Every screen is also an agent conversation. Show the AgentBar under the page header with the MCP tools that do the same work.
- Until real photos arrive, people are initials on `brand-subtle` discs and companies are initials on a tile. Never stock photos or generated faces.

## Icons

- Lucide, outline, 2px stroke, round caps and joins. Twelve Credalent evidence icons (`ev-verified`, `ev-claim`, `ev-contradiction`, `ev-unassessed`, `ev-score`, `ev-chain`, `ev-work-sample`, `ev-rubric`, `ev-decision-pack`, `ev-live-defence`, `ev-provenance`, `ev-agent`) cover what Lucide lacks; all are in the **Icons** asset group. In code: `lucide-react`. Sizes: 18px in nav and buttons, 16px trailing arrows, 14px inside chips.
- Icons inherit the text colour. Inside a 40px tile they sit on `brand-subtle` in `brand-text`; a tile turns teal, amber, red or violet only with that meaning.
- A trailing arrow means "go to the next step"; a chevron means "open this row". No emoji, no filled icons, no two-colour icons.

The Icons asset group: the twelve `ev-` icons sit on a 24px grid, 2px stroke, round caps, drawn to sit beside Lucide; the files are in navy ink #142343 for use in `<img>`, and screens inline the same paths with `stroke="currentColor"`. Everything else is Lucide, from this curated set before any other: `activity`, `arrow-right`, `badge-check`, `banknote`, `bell`, `briefcase-business`, `building-2`, `calendar-days`, `chart-no-axes-column`, `check`, `check-check`, `chevron-down`, `chevron-right`, `circle-alert`, `clipboard-check`, `clock`, `credit-card`, `download`, `external-link`, `eye`, `file-check-2`, `file-search`, `file-text`, `files`, `filter`, `flag`, `git-branch`, `globe`, `history`, `inbox`, `info`, `layers`, `layout-dashboard`, `link`, `list-checks`, `lock-keyhole`, `log-in`, `mail`, `map-pin`, `message-square`, `mic`, `package`, `pencil`, `phone`, `play`, `plus`, `receipt`, `scale`, `search`, `send`, `settings`, `shield-check`, `sliders-horizontal`, `sparkles`, `star`, `target`, `toggle-right`, `trash-2`, `upload`, `user-plus`, `users`, `video`, `x`.

## Logo

- Use the files in **Logos**: `credalent-logo.svg` on light grounds, `credalent-logo-on-dark.svg` on `panel` and photos, `credalent-mark.svg` alone at small sizes.
- Clear space is a quarter of the tile. Minimum tile size is 20px. Never recolour, outline or rotate it.

The Logos asset group: `credalent-logo.svg` (navy wordmark, ink #142343) for light grounds; `credalent-logo-on-dark.svg` (white wordmark) for `panel` and photos; `credalent-mark.svg` is the tile alone, for favicons, avatars and "Powered by Credalent". The tile is always cobalt #315AEB with a white C and a mint #8EF1DF tick. The wordmark is outlined Inter Bold, so no font is needed.

## Components

Build screens from: DataViz, Expandable, AgentBar, AppShell, Button, Card, TaskRow, Chip, Score, CompetencyRow, EvidenceHighlight, EvidenceMarkers, Field, DataTable, PreviewConfirm, Note, EmptyState, InkPanel, EmailLayout. Each has guidelines and a live preview; the classes are in `components/bundle.css` under the `cr-` prefix, inside a root with class `cr`.

## Using this system on a Design canvas

Load `project/tokens.css` first, then `project/components/bundle.css`. Copy `project/tokens.json` and the two files under `project/fonts/` with them. Put class `cr` on the root element. There is no script and no component bundle: components are classes from `bundle.css` applied to plain markup. Inline icons as stroke SVG.
