# ADR-024: Credalent Blue replaces the Case file design system

- **Status:** Accepted, 12 Dec 2026, by the owner (the global theme first, then one page at a time).
- **Ticket:** AIV-P1-501 (#1458), epic AIV-P1-E20 (#1457).
- **Amends:** [DESIGN.md](../../DESIGN.md) ("Ink does the work" becomes "Cobalt acts, ink reads"; type, spacing, radius, controls, colour tokens) and [AGENTS.md](../../AGENTS.md) section 4 (the token source and the design rules). Keeps [ADR-016](ADR-016-workspace-branding.md) (the four workspace accents) as it is.

## Context

The Case file system (ink on warm paper, a yellow highlighter, Bricolage and Hanken Grotesk) made every page read alike and left numbers hard to scan. The owner drew a new system, Credalent Blue, in a claude.ai design system artifact, and redrew the recruiter journey with it as the `R-*` artboards: cards, one number per Kpi card, and a fixed grammar for evidence (solid backed, hatched claim, empty unknown).

Every Case file colour token has a Credalent Blue token of the same name, so the theme can change in `tokens.json` without touching feature code. Page layouts cannot change that way: each needs its own port.

## Decision

1. **The theme changes once, everywhere.** `packages/tokens/src/tokens.json` holds the Credalent Blue values, light and dark, with its 19 new colour tokens (`action-subtle`, `action-text`, `on-brand`, `brand-mint`, `panel`, `on-panel`, `on-panel-2`, `score-fill`, `score-track`, `claim-a`, `claim-b`, `ai-*`, `data-*`), spacing steps 20 and 36, radii 7 / 10 / 17 / 20 / full, and 44 px controls. Aliases in the design system (`action` = `{brand}`) are resolved to hex, so the contrast tests read every pair. Every surface takes the theme at once: the recruiter app, the candidate site, the portal, the website and the operator console.
2. **Layouts move one page at a time**, each from its `R-*` artboard, in the epic's order ([screens.md](../01-design/screens.md)). Until its port, a page keeps its Case file layout in the new theme. The candidate profile keeps its 5.2c layout (owner).
3. **Inter replaces Bricolage and Hanken Grotesk**, self-hosted like the fonts before it (AIV-P0-921): Google's variable file at the same `google/fonts` commit, pinned to `opsz=14` and cut to Latin and Latin Extended (135 KB). `font-display` stays as the heading role and is Inter too, so no feature file changes. IBM Plex Sans Arabic comes with right-to-left (AIV-P5-E02).
4. **The score grammar uses its own tokens.** The shared score bar draws backed in `--score-fill`, the claim in the `--claim-a`/`--claim-b` hatch and the track in `--score-track`; claims still count zero (AGENTS.md 1.6), and forced colours still redraw all three.
5. **The highlight keeps its one job.** `--hl` is mint now; it still marks cited evidence and the frozen list of exceptions in DESIGN.md, enforced by `tests/architecture/src/highlighter.test.ts`. Violet (`--ai-*`) is the assistant only.

## Deviations from the design system

- **Motion stays 120 ms**, not its 150 ms: 120 is the one value across the code (`duration-120`, AGENTS.md section 4), and the difference is not visible.
- **Emails and the Entra sign-in branding** keep their own colours for now, except the workspace accents and `on-accent`, which emails read from the same values as `tokens.json` (`branding.test.ts`): emails move in epic step 10 (R-Message), and the Entra branding is the owner's to apply (`infra/scripts/entra-branding`). The ChatGPT and Claude widgets bundle `@credalent/ui`, so they take Credalent Blue with it.
- **Weights 500 and 600** still appear in feature code; Inter is variable, so they render, and each page port moves them to 400 or 700.

## Consequences

- Every visual snapshot changes once, in AIV-P1-501.
- Page ports are layout-only changes on settled tokens, so each can be reviewed against its artboard alone.
