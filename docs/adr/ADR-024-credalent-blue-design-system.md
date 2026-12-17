# ADR-024: Credalent Blue replaces the Case file design system

- **Status:** Accepted, 12 Dec 2026, by the owner (the global theme first, then one page at a time).
- **Ticket:** AIV-P1-501 (#1458), epic AIV-P1-E20 (#1457).
- **Amends:** [DESIGN.md](../../DESIGN.md) ("Ink does the work" becomes "Cobalt acts, ink reads"; type, spacing, radius, controls, colour tokens) and [AGENTS.md](../../AGENTS.md) section 4 (the token source and the design rules). Keeps [ADR-016](ADR-016-workspace-branding.md) (the four workspace accents) as the fallback, and [ADR-016 point 8](ADR-016-workspace-branding.md#8-an-agencys-own-brand-colour-owner-15-dec-2026-aiv-p1-551) adds the agency's own colour (15 Dec 2026): the internal app stays Credalent Blue; only the agency-facing surfaces take `--agency`.

## Context

The Case file system (ink on warm paper, a yellow highlighter, Bricolage and Hanken Grotesk) made every page read alike and left numbers hard to scan. The owner drew a new system, Credalent Blue, in a claude.ai design system artifact (corrected 12 Dec 2026 and named the only design source on 13 Dec 2026: [Credalent Design System](https://claude.ai/code/artifact/f2446cc7-bf21-401a-b3af-08b589b966d3)), and redrew the recruiter journey with it as the `R-*` artboards: cards, one number per Kpi card, and a fixed grammar for evidence (solid backed, hatched claim, empty unknown).

Every Case file colour token has a Credalent Blue token of the same name, so the theme can change in `tokens.json` without touching feature code. Page layouts cannot change that way: each needs its own port.

## Decision

1. **The theme changes once, everywhere.** `packages/tokens/src/tokens.json` holds the Credalent Blue values, light and dark, with its 19 new colour tokens (`action-subtle`, `action-text`, `on-brand`, `brand-mint`, `panel`, `on-panel`, `on-panel-2`, `score-fill`, `score-track`, `claim-a`, `claim-b`, `ai-*`, `data-*`), spacing steps 20 and 36, radii 7 / 10 / 17 / 20 / full, and 44 px controls. Aliases in the design system (`action` = `{brand}`) are resolved to hex, so the contrast tests read every pair. Every surface takes the theme at once: the recruiter app, the candidate site, the portal, the website and the operator console.
2. **Layouts move one page at a time**, each from its `R-*` artboard, in the epic's order ([screens.md](../01-design/screens.md)). Until its port, a page keeps its Case file layout in the new theme. The candidate profile keeps its 5.2c layout (owner).
3. **Inter replaces Bricolage and Hanken Grotesk**, self-hosted like the fonts before it (AIV-P0-921): Google's variable file at the same `google/fonts` commit, pinned to `opsz=14` and cut to Latin and Latin Extended (135 KB). `font-display` stays as the heading role and is Inter too, so no feature file changes. IBM Plex Sans Arabic comes with right-to-left (AIV-P5-E02).
4. **The score grammar uses its own tokens.** The shared score bar draws backed in `--score-fill`, the claim in the `--claim-a`/`--claim-b` hatch and the track in `--score-track`; claims still count zero (AGENTS.md 1.6), and forced colours still redraw all three.
5. **The highlight keeps its one job.** `--hl` is mint now; it still marks cited evidence and the frozen list of exceptions in DESIGN.md, enforced by `tests/architecture/src/highlighter.test.ts`. Violet (`--ai-*`) is the assistant only.

## Deviations from the design system

- **Emails and the Entra sign-in branding** keep their own colours for now, except the workspace accents and `on-accent`, which emails read from the same values as `tokens.json` (`branding.test.ts`): emails move in epic step 10 (R-Message), and the Entra branding is the owner's to apply (`infra/scripts/entra-branding`). The ChatGPT and Claude widgets bundle `@credalent/ui`, so they take Credalent Blue with it.

- **The AgentBar's prompts stay 44 px targets**, not its 32 px pills: AGENTS.md section 4 sets 44 px touch targets, and the shared `Agent` keeps them.
- **PreviewConfirm's assistant chip** is a prop (`suggestedLabel`), since `@credalent/ui` holds no copy.
- **The preview-confirm card prints no "Nothing changes until you confirm." line**, because AGENTS.md 4 says the card does not say so (AIV-P1-463).
- **"Not inspected yet"** stays where the design system says "Unassessed" (owner, 5 Dec 2026).

## The corrected system (owner, 12 Dec 2026)

The owner corrected the design system the same day (artifact "Credalent Design System"). Its colours, tokens and `bundle.css` values did not change; its rules and component set did, and the repository copy ([credalent-blue.md](../01-design/credalent-blue.md) and [`credalent-blue/`](../01-design/credalent-blue/)) is that version:

- **Two weights only**, Inter 400 and 700. The theme maps `font-medium` to 400 and `font-semibold` to 700, so feature code renders in the two weights from one place; page ports still write `font-normal` or `font-bold`.
- **The page title drops to 26 px below 768 px** ([surfaces.md](../01-design/credalent-blue/surfaces.md)); `text-title` reads `var(--text-title)` so one media query changes it.
- **Twenty components**: AgentBar, AppShell, Button, Card, Chip, CompetencyRow, DataTable, DataViz, EmailLayout, EmptyState, EvidenceHighlight, EvidenceMarkers, Expandable, Field, InkPanel, Logo, Note, PreviewConfirm, Score and TaskRow. The earlier per-class folders (Agent, Basis, Calendar, Chain, Dialog, Empty, Highlight, Kpi, Link, Lockup, Mix, Nav, Panel, Pipeline, Ring, SegmentedControl, Stat, Steps, Strength, Table, Tabs, Tile, Topbar, Vbar) are gone; their classes stay in `bundle.css`.
- **Evidence states are named exactly**: "Meets target", "Below target", "Claim only", "Not inspected yet" (see Deviations), and the provenance words "Independently corroborated", "Candidate-submitted", "Claim awaiting validation", "Contradictory" ([evidence.md](../01-design/credalent-blue/evidence.md)).
- **Dialogs are 550 px**, over a 40% `panel` scrim; and an assistant proposal carries the violet "Suggested by Credalent" chip.
- **Every screen is also an agent conversation**: the AgentBar under the page header, up to two prompts and the real MCP tool names.
- **Motion is 150 ms**, as the system says (owner, 12 Dec 2026, replacing the earlier 120 ms deviation): `--motion-duration` in `tokens.json`, read by the one `duration-motion` utility and by the website's sequence (`marketing.css`, `Reveal.tsx`), so the speed changes in one place.
- **Icons**: Lucide, 18 px in nav and buttons, 16 px trailing arrows, 14 px in chips.

## Consequences

- Every visual snapshot changes once, in AIV-P1-501.
- Page ports are layout-only changes on settled tokens, so each can be reviewed against its artboard alone.
