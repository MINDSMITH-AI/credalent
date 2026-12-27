# Credalent design system: Credalent Blue

Source of truth: the corrected Credalent design system, the claude.ai artifact ["Credalent Design System"](https://claude.ai/code/artifact/f2446cc7-bf21-401a-b3af-08b589b966d3) (owner, 12 Dec 2026; the only design source, owner, 13 Dec 2026; [ADR-024](docs/adr/ADR-024-credalent-blue-design-system.md)), copied to [`docs/01-design/credalent-blue.md`](docs/01-design/credalent-blue.md) with its [evidence grammar](docs/01-design/credalent-blue/evidence.md), [mobile, right-to-left, email and print](docs/01-design/credalent-blue/surfaces.md), [theming](docs/01-design/credalent-blue/theming.md) and one guide and preview per component in [`docs/01-design/credalent-blue/components/`](docs/01-design/credalent-blue/components/) (AgentBar, AppShell, Button, Card, Chip, CompetencyRow, DataTable, DataViz, EmailLayout, EmptyState, EvidenceHighlight, EvidenceMarkers, Expandable, Field, InkPanel, Logo, Note, PreviewConfirm, Score, TaskRow), and the screen artboards of the claude.ai Design canvas "Credalent · Evidence Intelligence", copied into [`docs/01-design/artboards/`](docs/01-design/artboards/). The redesigned recruiter screens are the `R-*` artboards (the canvas's "Recruiter journey" page); a screen not yet ported keeps its Case file artboard for layout and takes the Credalent Blue tokens. Every screen artboard is the spec for its screen; build from the file, not from this summary (AGENTS.md section 4). [`docs/01-design/screens.md`](docs/01-design/screens.md) maps them.

**Cobalt acts, ink reads:** text is ink (`--text`), primary actions, links, selection and the backed part of a score are the fixed cobalt brand (`--action`, `--brand`, `--score-fill`); a claim is the `--claim-a`/`--claim-b` hatch, unknown the empty `--score-track`. **Violet (`--ai-*`) is the assistant and nothing else; red (`--err`) is a broken workflow or a contradiction, never a weak candidate.** **The highlight (`--hl`, mint) marks cited evidence and nothing else.** The logo is not a highlight exception: it is a cobalt tile with a white C and a `--brand-mint` tick, fixed in every theme and workspace (`credalent-mark.svg`). The approved website and candidate home (AIV-P1-531) end their headlines in cobalt and reserve the highlighter for the sample's cited work. The sign-in and create-workspace pages (R-Website, R-SignIn and R-SignUp artboards) no longer lay it on a headline: their headlines end in the brand colour or, on the ink panel, in `brand-mint`, and the highlighter marks only the cited words of their sample candidate. **Emails** are the other exception: there the highlighter marks what the recipient must do or provide, chosen by their role (the evidence a candidate is asked for; the action a recruiter or hiring owner must take), one highlight group per email, always with an ink underline and `*asterisks*` in the plain-text version, never on a candidate's own claim quoted back to them, and none when nothing is required. **Simple mode** (owner decision, 5 Dec 2026, AIV-P1-263) is another exception: on recruiter pages the highlighter may also mark the **top pick** and the **strongest candidate on a skill**, always with an ink outline and a word or icon ("Top pick", ★), never alone, and never the viewed candidate or anything else. Simple mode's **Match %** is the backed score (`ScoreWithUncertainty`'s solid part, whose "N of 100 backed by evidence · up to M if claims hold" stays its accessible name); a claim's level is striped and labelled "from the CV, not yet checked", and counts zero. The Interviews calendar uses no highlighter since its Credalent Blue port (AIV-P1-514): today is tinted `--brand-subtle`, the next interview outlined in `--brand`, and an interview's state has its own colour, always with its icon and word: next brand, today `warn`, upcoming `info`, scorecard due `err`, done `ok`, a suggested time dashed and hatched. The **top-bar search** (AIV-P1-162, as its ticket asks) also marks, in an Evidence result, the query's words where they occur in the item's own excerpt (its source is named once, under it), through `EvidenceHighlight` (ink underline and a hidden "matches your search"); never in a claim or a point to check in interview, which stay plain, and never on the candidate's name. **This list is frozen** (AIV-P1-384): it is complete as written, no exception is added without an ADR, and `tests/architecture/src/highlighter.test.ts` fails when a file outside it uses the highlighter token. Status colour always travels with an icon and a word, and every number says whether it was observed, borrowed as a baseline, or projected.

**The workspace accent and the agency colour** ([ADR-016](docs/adr/ADR-016-workspace-branding.md)) are the only colours that are not Credalent's: a workspace picks one of four accent tokens (`--accent-teal` "Deep teal", `--accent-ink` "Ink", `--accent-mulberry` "Mulberry", `--accent-amber` "Amber", with `--on-accent` on them), or, since 15 Dec 2026 (point 8), its own brand colour: a validated `#RRGGBB` stored with the workspace and read only as the scoped variables `--agency` and `--on-agency` (the text colour is computed to reach 4.5:1, dark on yellow, light on burgundy; features never write the hex). The accent or the brand colour appears only on the workspace's logo tile, its links and primary button on candidate-facing pages and in its emails, and, on the decision pack the hiring owner sees, its preview and its invitation email, a full-width branded header band with the logo, the agency name and the job title (no longer only a 4 px strip). The brand colour is the same in light and dark. The recruiter app stays Credalent Blue. It never colours scores, evidence, provenance, the highlighter, status or anything else in the recruiter app, and it never replaces the highlighter: cited evidence, and in emails what the recipient must do, stay marked with `--hl` only. "Powered by Credalent" stays in small type wherever a workspace's branding shows.

## Typography

| Role                       | Font                   | Size / line · weight                                                                                   |
| -------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------ |
| Kpi number (`text-metric`) | Inter                  | 38 / 1.2 · 700, −1.45px                                                                                |
| Page title (`text-title`)  | Inter                  | 34 / 1.2 · 700, −1.45px (`tracking-tight`); 26 under 768                                               |
| Heading (`text-section`)   | Inter                  | 20 / 1.3 · 700                                                                                         |
| Card title (`text-card`)   | Inter                  | 16 / 1.4 · 700                                                                                         |
| Body (`text-body`)         | Inter                  | 15 / 1.46 · 400                                                                                        |
| Label (`text-label`)       | Inter                  | 14 / 1.4 · 700: buttons, table headers, field labels                                                   |
| Metadata (`text-meta`)     | Inter                  | 13 / 1.4 · 400. The smallest running text.                                                             |
| Chip, eyebrow              | Inter                  | 12 / 1.3 · 700; eyebrow 11 / 1.4 · 700, uppercase, +1.5px                                              |
| Evidence source            | JetBrains Mono         | 13 / 18 · 400                                                                                          |
| Client pack masthead       | Inter                  | 30–48 / 1.08 · 700, −0.05em (`text-masthead`): the job title in the agency's header band, nowhere else |
| Client pack note           | Georgia (`font-serif`) | 20 / 1.35 · 400: the recruiter's signed quote on the client pack, nowhere else (ADR-016 point 8)       |

Numbers use `font-variant-numeric: tabular-nums`. Inter ships two weights only, Regular 400 and Bold 700: no medium, no semibold, no italics. The theme maps `font-medium` to 400 and `font-semibold` to 700 (`packages/ui/src/styles.css`), so older feature code renders in the two weights until its page port cleans it up. `font-display` is the heading role and is Inter too. Below 768 px the page title (`text-title`) drops to 26 px; nothing else in the product scale changes. No other sizes in the product UI; the marketing site, the candidate home, the sign-in and create-workspace pages (SignIn and SignUp artboards: ink panel headline, 32 / 40 page title, 16 / 24 lead, 20 px wordmark) and the candidate site's header wordmark (CHome artboard) may use display sizes (`clamp()` headlines in Inter 700) and the Landing artboard's reading sizes (15, 16, 17 and 20 px).

## Spacing, radius, controls

- Spacing scale (px): 4 · 8 · 12 · 16 · 20 · 24 · 32 · 36 · 48 (`space-5` between cards in a grid, `space-6` between a page's blocks (`PageContainer`, `PageLayout`) and inside a card, `space-6` the page gutter from 768 px, `space-4` below it; owner, 18 Dec 2026).
- Radius: 7 tags · 10 controls · 17 cards · 20 dialogs (`rounded-dialog`) · full for avatars and score bars. Chips are pills.
- Controls: 44 standard and touch (default); compact 36 only in dense tables and the operator console's side menu, with a fine pointer (owner, 27 Dec 2026; `Button size="compact"` is 44 anywhere else: it shrinks only inside a `data-dense` table). A segmented control is 44: 38 px options in a 3 px track. Large buttons 52 (`size="large"`) on the website, the sign-in pages and the join page; their form fields are 44. The primary button carries `shadow-action`.
- Focus: 3 px ring in `--focus`, offset 2 px, on every control.
- Motion: 150 ms (`--motion-duration`, the `duration-motion` utility; owner, 12 Dec 2026) with `cubic-bezier(.16,1,.3,1)`, on colour, background, border, opacity and small transforms only, off under reduced motion. No entrance animation in the product. The website's entrance and hero sequence may run longer, in 150 ms steps (every delay and duration a multiple of 150 ms), through `motion` in `features/marketing-home` and the candidate home hero (`marketing.css`) only; the server-rendered page is already in its final state. The hero card's pointer tilt is a spring (no fixed duration), mouse only and off under reduced motion.

## One grid, one scale (AIV-P1-530)

- Columns line up: label and value pairs are a two-column grid, lists that compare people have fixed columns with a dash for a missing value, and cards in a row share their rows (subgrid).
- A chip never wraps; the column or line around it makes room.
- Backed scores are `--score-fill`, quantities are `--data-blue`, ink is for text and reference marks.
- **One exception (owner, 14 Dec 2026):** the candidate profile's "Against what the job needs" (radar and level bars) draws evidence-backed coverage light green (success tokens) with a visible outline, the job's need in ink (owner, 19 Dec 2026: cobalt read the same as the claim hatch) and a claim as the hatch or a dashed edge, never green. Everywhere else cobalt remains the backed colour. The radar is the default view; an icon button switches to level bars and the choice is not remembered.
- `credalent/ui-scale` (lint) fails on arbitrary type, radius or border values, weights other than bold and normal, Tailwind's default text sizes, other control heights and a large button outside a public page.

## Colour tokens

Themes are set by `data-theme="light"` (default) or `data-theme="dark"` on the root.

| Token               | Light                   | Dark                    |
| ------------------- | ----------------------- | ----------------------- |
| `--bg`              | `#F4F7FC`               | `#0B1226`               |
| `--surface`         | `#FFFFFF`               | `#141D36`               |
| `--surface-subtle`  | `#EFF3F9`               | `#0F172C`               |
| `--surface-raised`  | `#FFFFFF`               | `#1C2743`               |
| `--border`          | `#E1E7F1`               | `#26324F`               |
| `--border-strong`   | `#D9E1EE`               | `#36456B`               |
| `--field-border`    | `#7A89A6`               | `#7184AD`               |
| `--text`            | `#142343`               | `#F2F5FB`               |
| `--text-2`          | `#485875`               | `#B9C3D6`               |
| `--text-3`          | `#5D6C86`               | `#94A3B8`               |
| `--action`          | `#315AEB`               | `#315AEB`               |
| `--action-hover`    | `#2448CF`               | `#2448CF`               |
| `--on-action`       | `#FFFFFF`               | `#FFFFFF`               |
| `--brand`           | `#315AEB`               | `#315AEB`               |
| `--brand-hover`     | `#2448CF`               | `#2448CF`               |
| `--brand-subtle`    | `#EAF0FF`               | `#1B2A5C`               |
| `--brand-text`      | `#244DD6`               | `#A9BEFF`               |
| `--hl`              | `#D5F6EB`               | `#0F4A40`               |
| `--hl-text`         | `#075F53`               | `#A6F2DF`               |
| `--focus`           | `#274AC8`               | `#A9BEFF`               |
| `--ok-bg`           | `#E1F7F1`               | `#0E2F2A`               |
| `--ok-text`         | `#066C5A`               | `#7FE3CF`               |
| `--ok-border`       | `#A9DFD2`               | `#1C5148`               |
| `--warn-bg`         | `#FFF3DD`               | `#33240C`               |
| `--warn-text`       | `#8F530B`               | `#F6C177`               |
| `--warn-border`     | `#F0D49B`               | `#6A4A14`               |
| `--err-bg`          | `#FFEDF0`               | `#3A1520`               |
| `--err-text`        | `#B83449`               | `#FFA8B5`               |
| `--err-border`      | `#F3C3CB`               | `#6E2A38`               |
| `--info-bg`         | `#EAF0FF`               | `#16244D`               |
| `--info-text`       | `#244DC9`               | `#A9BEFF`               |
| `--info-border`     | `#C6D4FA`               | `#2A3F80`               |
| `--accent-teal`     | `#0B3D5C`               | `#8CC8EA`               |
| `--accent-ink`      | `#142343`               | `#F2F5FB`               |
| `--accent-mulberry` | `#7A2A5E`               | `#E7A6D3`               |
| `--accent-amber`    | `#8A4B08`               | `#F2B56B`               |
| `--on-accent`       | `#FFFFFF`               | `#0B1226`               |
| `--on-brand`        | `#FFFFFF`               | `#FFFFFF`               |
| `--brand-mint`      | `#8EF1DF`               | `#8EF1DF`               |
| `--action-subtle`   | `#EAF0FF`               | `#1B2A5C`               |
| `--action-text`     | `#244DD6`               | `#A9BEFF`               |
| `--panel`           | `#142343`               | `#1C2743`               |
| `--on-panel`        | `#FFFFFF`               | `#FFFFFF`               |
| `--on-panel-2`      | `#AEB9C7`               | `#AEB9C7`               |
| `--score-track`     | `#EAF0F7`               | `#26324F`               |
| `--score-fill`      | `#315AEB`               | `#6C8BF7`               |
| `--claim-a`         | `#E3EAFF`               | `#1B2A5C`               |
| `--claim-b`         | `#5877DD`               | `#7692EA`               |
| `--ai-bg`           | `#F0EBFF`               | `#251B47`               |
| `--ai-text`         | `#6740BD`               | `#C7B4FF`               |
| `--ai-border`       | `#D8CCF7`               | `#433080`               |
| `--data-blue`       | `#315AEB`               | `#5B7DF5`               |
| `--data-teal`       | `#0DA793`               | `#14B8A6`               |
| `--data-violet`     | `#8562E9`               | `#9A7BF2`               |
| `--data-amber`      | `#E89A32`               | `#F59E0B`               |
| `--data-muted`      | `#A0B5E3`               | `#5E7098`               |
| `--shadow-1`        | `0 2px 5px #23365d0a`   | `none`                  |
| `--shadow-control`  | `0 2px 3px #182b530f`   | `none`                  |
| `--shadow-action`   | `0 3px 6px #315aeb33`   | `none`                  |
| `--shadow-float`    | `0 25px 65px #254b9f1a` | `0 25px 65px #00000080` |
| `--shadow-pop`      | `0 18px 80px #14234333` | `0 18px 80px #000000a6` |

Form fields use `--field-border` (≥3:1, WCAG 1.4.11); every other border keeps `--border`/`--border-strong`. Owner decision, 18 Nov 2026.

Text selection uses the highlight. The marketing site's, the candidate home's and the sign-in pages' dark panels are built with the dark theme's tokens (`data-theme="dark"`, `--surface` `#141D36`, `--text` `#F2F5FB`), so they stay dark in either theme; new screens use the `--panel` tokens (`bg-panel`, `text-on-panel`) as the R-* artboards draw them. Charts take `--data-blue`, `--data-teal`, `--data-violet`, `--data-amber`, `--data-muted` in that order, and always label amber and muted.

## Domain components (all in `@credalent/ui`)

| Component                | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Status chip**          | Subtle ground with its own text and border token, plus an icon and a word: Supported (ok), Needs validation (warn), Contradiction (err), Informational (info).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **Button**               | 44 px. **One primary per view.** Variants: primary (cobalt `--action`), secondary (outlined), ghost, disabled ("Unavailable"). In a crowded row a secondary action may show an icon and a short word; the full action stays its accessible name and contains the visible word (AIV-P1-724).                                                                                                                                                                                                                                                                                                                                                           |
| **Icon button**          | Square, 44 px, icon only, its words in a tooltip on hover and focus and at the start of its accessible name. Only for secondary table and row actions where text buttons would crowd (AIV-P1-319); never the primary action or a lone one, except the job header's Add CVs (owner, 10 Dec 2026, AIV-P1-453) and the Calibrate page's owner-approved "Skip to Interviews" and "Go to Interviews" links and its view radios (`IconRadioGroup`, AIV-P2-071), and the edit and leave-out controls of its AI draft preview (AIV-P2-142), which also state the chosen or drafted view in words. Touch shows no tooltip, so the icon must be plain (lucide). |
| **Value-basis marker**   | Every metric carries one: Observed (solid square), Baseline (outlined square), Projection (dashed square), Not yet available (rule). In a table the marker may sit once in the column header (`DataTableColumn.basis`), so its cells hold only the number; a cell with nothing to show is an em dash (`NotAvailable`, "Not yet available" for assistive technology) and the header or a row note says why. Never an invented figure, and never a column with mixed bases and no marker per row.                                                                                                                                                       |
| **Provenance tag**       | Icon and word, never colour alone: Confirmed by a second source · Sent by the candidate · Interviewer's word · Claim, not yet shown in work · Sources disagree · To check in interview.                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Level meter**          | Five segments in neutral ink and the words "N of 5": the level a job needs, never read as a grade.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Strength meter**       | Three segments in neutral ink, so it is not read as pass or fail: Strong · Medium · Supporting · Claim only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Score bar**            | Solid fill for the backed score, hatched segment for the range still resting on claims, with the caption "62 of 100 backed by evidence · up to 78 if claims hold in interview"; in a table cell, "62 of 100" and "up to 78 if claims hold".                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Evidence highlight**   | `<mark>` in `--hl` on the exact text the assessment cites (in an email: what the recipient must do; in Simple mode also the top pick and the strongest per skill, with a word or ★), plus an ink underline or outline so it reads without colour (WCAG 1.4.1).                                                                                                                                                                                                                                                                                                                                                                                        |
| **Competency row**       | Name, weight and type ("Weight 20% · mandatory"), strength, provenance, source count link. Against the job's need, the shared bar's chip says exactly "Meets target" (ok), "Below target" (neutral, solid partial bar), "Claim only" (amber, striped) or "Not inspected yet" (neutral, empty; owner, 5 Dec 2026) (credalent-blue CompetencyRow); a claim still counts zero.                                                                                                                                                                                                                                                                           |
| **Dialog**               | One width (720 px, owner 19 Dec 2026: 550 px was too narrow for decisions), over a 40% `--panel` scrim, and never taller than the window. Only its content scrolls: the title, close button and `DialogFooter` stay in view. The footer is right-aligned, Cancel first and the main action last, with a failed save's message above them. Only a preview of a whole page is wider. A record opened beside the page is a narrower side panel (`side`).                                                                                                                                                                                                 |
| **File-import dialog**   | The one way to import files (owner's mock, 20 Dec 2026; "Add CVs" is the first): title with what the files are for, the type's own fields first, a switch when there is more than one kind of file, the drop zone (`FilePicker zone`: "Drop X here or browse files", with the limits), "Review files" with one card per file and its state, the confirmation, and a footer with the ready count, Cancel and the add button.                                                                                                                                                                                                                           |
| **Preview-confirm card** | Assistant and bulk actions: title "Preview: …", current versus proposed state, consequence text, Cancel / Edit / Confirm in a dialog (Confirm / Edit / Cancel in the inline banner), with no footer sentence (AIV-P1-463). An assistant proposal carries the violet "Suggested by Credalent" chip (`suggestedLabel`).                                                                                                                                                                                                                                                                                                                                 |
| **Agent bar**            | `Agent` (credalent-blue AgentBar): under the page header, up to two prompts in the person's words (each does something) and, as plain words after "Your agent can also:", what the person's agent can do there (`actions`), never a tool id (owner, 13 Dec 2026); violet is the assistant only. A person can hide it (a flag cookie, no personal data); it comes back from a button in the page header (AIV-P1-530). Its prompts are 44 px targets, not the system's 32 px pills (AGENTS.md section 4).                                                                                                                                               |
| **Task row**             | `TaskRow` / `TaskList` (credalent-blue TaskRow): icon tile, a title that starts with a verb, one context line and one button; only the first row's button is primary, at most five rows, then a link to the full list. At least 44 px; the row is not a link, the button is. A red tile means broken, never "overdue".                                                                                                                                                                                                                                                                                                                                |
| **Menu**                 | `Menu`: a row's "More actions" (…) and other action menus in the app (the candidate site's Account menu stays hand-rolled until its script budget allows). It opens over the page beside its trigger, never inside the layout, so opening it moves nothing and a table never clips it. Every item has an icon and its words, never one alone. Enter, Space or ArrowDown opens it on the first item, the arrows move, Escape, Tab or a choice closes it with focus back on the trigger. An item that changes a record opens its preview, never the change (AIV-P1-672).                                                                                |

## Screen layout

- Recruiter app: left sidebar (My desk, Inbox, Jobs, Interviews, Candidates, Decision packs, Value dashboard; counts as badges), top bar with search, "Synthetic demo data" label and the account menu; "Ask Credalent" is a round icon at the bottom corner that opens the assistant as a floating chat window over the page (owner, 18 Dec 2026). The top bar and sidebar stay put and, on a job, the title and step bar stay under the top bar while the page scrolls (owner, 19 Dec 2026).
- Job pages share one step bar: six steps (Calibrate left the bar on 19 Dec 2026; "Calibrate with AI" is on Ranking), their names and states as [screens.md](docs/01-design/screens.md) lists them (AIV-P1-255, AIV-P1-330, AIV-P1-337). Each step's state is in its accessible name. A step card is two fixed lines, the name and count truncated on the first and the state on the second, so every card is one height; it is navigation (links), not the `Steps` progress component (AIV-P1-694).
- Pages sit in one frame, `PageContainer`: up to 1600 px wide (`--container-page`), centred, with a 24 px gutter on each side from 768 px and 16 px below it; 32 px top, 48 px bottom (owner, 18 Dec 2026: narrower gutters, more room for tables). No page sets its own width or padding. Every paragraph in the page is capped at 72ch by one base-layer rule in `globals.css` (a `max-w` class on it still wins), and forms and the ranking chart keep their own width limits, start-aligned. Wide tables scroll inside their box at phone width.

**Page system (AIV-P1-530).** A recruiter page is `PageLayout` (or `PageHeader`), then the `Agent` bar, then a `Toolbar`, then content, one 24 px gap apart; no page builds its own header or filter row. In the `Toolbar`, the left says which records (`FilterTabs bare`), the right holds search (`ToolbarSearch`, with its magnifier), selects (`ToolbarSelect`, the label inside) and the view switch, in that order. A filter's submit button, where a server list needs one, is secondary. One page has one H1: a breadcrumb above it is `Breadcrumb`, and a job tab's own heading under the job's H1 is `PageHeader step` (an H2 at 20 px, never a second 34 px title). A list longer than a page ends with the shared `Pager` in the `DataTable` footer: 10 rows a page everywhere, the console's master data lists, Workspaces and Version history included (owner, 24 and 27 Dec 2026: no long scroll; AIV-P1-760); an end step is disabled, never hidden (AIV-P1-694).

**Page frame (AIV-P1-760, owner, 27 Dec 2026).** On every signed-in page (recruiter app and operator console), from 1024 px the window never scrolls. The top bar and sidebar are fixed; the page scrolls in its own area between the top bar and the bottom bar, and the page's header (breadcrumb, title, actions: `PageHeader`) stays at the top of that area. On a job the title and step bar stay as one group, on screens at least 800 px high. The assistant's window and icon take their room inside the area; a list page keeps the icon's room in its own foot, and while the assistant's window is open a list page scrolls as any other. Under 1024 px the window scrolls as a whole. Printed, the whole page prints. Back and Forward put the area back where it was, a new page starts at its top, and the page takes the focus on arrival, so the keyboard scrolls it at once. A workspace notice (paused, support access, trial ended) sits above the page's header and scrolls away under nothing.

**List pages.** A page that is one table and nothing under or beside it gives its `DataTable` the `fill` prop: from 1024 px the page does not scroll either, the filters, column headers and pager stay in place, and only the table's rows scroll, inside the table (the scroll box takes focus when no control inside can scroll it). The table is never shorter than its filters, header, three rows and pager; in a window shorter than that the page's area scrolls. A page with anything else (a second table, cards beside or under the list, a dashboard, a record, a job page, Settings) does not use `fill` and scrolls as a whole in its area. A closed row is one line and 44 px with its border (a 36 px dense button with a fine pointer; touch targets stay 44 px), and the header row 40 px (44 px where a column sorts or rows can be selected, because those controls keep a 44 px target). A list with more than one page keeps the height of a 44 px header and 10 rows (484 px), so a short last page does not move the pager; the space is empty, never blank rows. A row that holds two lines or an avatar is taller and its pager can still move: keep a list's rows to one line.

**Bottom bar.** A page has at most one bottom bar, `FormFooter`: 64 px on `--surface` with a top border, from 1024 px fixed to the foot of the window from the sidebar's edge to the window's edge, outside what scrolls (the area ends at the bar's real height). Under 1024 px it sticks to the foot of the window as wide as its form, so it never covers the open menu. Its buttons are at the right with the page gutter as padding; the left carries the one line that matters: a destructive action, a failed save's message, or what Save does here ("A second person approves before this goes live."). A list page's Add is in it. A form's buttons read exactly **Cancel** and **Save** (`forms.cancel`, `forms.save`); where one page has several Save buttons each keeps a longer accessible name that starts with "Save" ("Save branding"). There is no separate "publish": Save is the main save, and where a second person must agree the button still reads Save. A button that is an action, not a save, keeps its verb (Merge, Send, Approve, Change state).

## Forms (owner, 16 Dec 2026)

One rule for every form in the recruiter app and the operator console. Build with the shared Field and the shared footer; never a local copy.

**Where a form lives.** A short form (about six fields, no sections) is a dialog. A record with sections, a repeating list or a reason is a page form, never a dialog. Master-data records (competency, job type, industry pack) are page forms.

**Columns.**

- 1 column is the default and the only layout in a dialog (720 px, see the Dialog row).
- A page form has a max width of 800 px, start-aligned. It never stretches with the window.
- 2 columns only on a page form, for two short, related fields that pair naturally: name + key, start + end, price + period.
- 3 columns only for very short values: numbers, dates, codes.
- Anything a person writes a sentence in (textarea, long help text) spans the full row.
- Fields read top to bottom, then left to right, so the order in the markup is the reading and tab order. Gap 20 px between fields and between columns.
- Under 640 px every form is 1 column, in the same order.

**Fields.**

- The label sits above the control: 14 px bold, always visible, never replaced by a placeholder.
- Required is the default. Mark the exception: an optional field ends its label with "(optional)" in regular weight. No asterisks.
- Help text sits directly under the control, 13 px `--text-3`, linked with `aria-describedby`.
- An error replaces the help line under the control: alert icon, then a message that says how to fix it, in bold `--err-text`. The control has `aria-invalid="true"` and `aria-describedby` pointing at the message. Never colour alone.
- Validate on blur and on submit, never on each keystroke. Keep what was typed. After a failed submit, focus moves to the first invalid field.
- Controls are 44 px with the `--field-border` edge. Width matches the input: names and titles fill the column, a number, date or code is 128 to 192 px, a select is at least 12 characters wide. A select (`Select`, `ToolbarSelect`) opens its list below the field, never over it, and flips above only when there is no room below (AIV-P1-696); the one exception is the public footer's theme switch (script budget), a native select that opens below only in Chrome 135+. Textareas are full width, 3 rows or more, and resize vertically only.
- A value fixed after saving (a key) is a read-only field with the help "Fixed once saved", not a disabled one.

**Sections.**

- A long record splits into sections stacked on one page, not tabs. Each section is a card: a heading (20 px), one line saying what it covers, then its fields. Five to seven fields at most per section.
- Order: identity, content, relations and repeating lists, then Publish (the reason).
- Use tabs only when the parts are independent: each has its own save and says so.

**Repeating rows** (aliases, linked skills).

- A list of one-field rows. Each row has Move up, Move down and Remove as 44 px icon buttons whose names include the row's value. Reorder buttons appear only where order matters.
- "Add a …" is a secondary button under the list, start-aligned. Adding focuses the new row. Removing changes the draft only and is undone by Cancel.
- A set whose size is fixed (levels 1 to 5) is not a list. It is a fixed grid of five rows, a label column (110 px) and a textarea each, with no add or remove. An error sits under the row it belongs to.
- A list of short single values (aliases) may add through a one-field dialog.

**Buttons.**

- Page form: the page's bottom bar ("Bottom bar" above): the title header stays, the form scrolls between it and the bar. The save error is on the bar's left. Buttons are right-aligned: Cancel (ghost), then the one primary, Save, last. There is no "Save draft" beside it, except on "Add a job" (Cancel, Save draft, Save), where it keeps an unfinished job. A page that is one form with one save has it in the bar (master data records, the workspace library, Add a job, a plan's preview, the rubric editor, the workspace's rounds); a page of several sections, each with its own save (Settings), keeps them in the sections.
- Dialog: `DialogFooter` as the Dialog row says: right-aligned, Cancel first, main action last, the failed save's message above them.
- A destructive action (Archive, Delete) sits apart at the far left of the bar, as a secondary button in `--err-text` with an icon and a word. It is never the primary and asks for a second confirmation.
- One primary per view. A form's primary reads "Save"; an action's label is a verb and its object: "Add alias", "Send request". Never OK, Submit or Yes. While saving the label becomes "Saving…" and the button is disabled. An invalid form is not disabled: let the person submit and show the errors.
- Unsaved changes: once the form differs from the saved record the bar shows a neutral note with a dot icon and the words "Unsaved changes". Leaving by link, Back, Cancel or closing a dialog asks "Leave without saving?" with Keep editing (primary) and Discard changes; that dialog is its own view, so its primary does not compete with the page's. A form with no changes leaves silently.

**Master data.**

- The header holds the name, then the status chip, then "Version N" and "Used by N jobs in M workspaces". Status is Draft, Published, Deprecated or Archived, each with its icon and word.
- A published version is read-only. Edit opens a new draft (version N+1) beside the live one.
- Publish needs a reason (required, in the last section, written to the audit log).
- Deprecating or archiving an entry that jobs use states how many, and changes none of them.

Artboard: "4.5 Competency editor (Forms rule)" on the Platform admin page of the design canvas; the Credalent Blue design system artifact carries the same rule on its Field component. Neither is copied into the repository yet (`docs/01-design/artboards/`, `docs/01-design/credalent-blue/components/Field/`): #1612 (AIV-P1-565) re-copies them.

Adoption: the rule binds new and rebuilt forms from 16 Dec 2026. The master-data forms adopt it in #1602 (AIV-P1-555) and #1617 (AIV-P1-568, page forms for the industry kit, job type and competency); any other existing form adopts it when its next ticket touches it, and is not flagged as a deviation before then. In a form, the "Columns line up" rule means columns share one grid and a short control sits at its column's start.

## Voice

Plain, specific, honest about uncertainty. Say what a number rests on ("7 of 9", "4 decisions"). Never "verified" without a second source. Never "rejected"; say "not taken forward". Use the real counts the screen has.

One name per thing: **job** (never "role" for a job; "role" is a member's workspace role), **hiring owner** (never "hiring manager"), **industry kit** (never "industry pack" or "domain pack": "pack" is only the decision pack), **scoring guide** (never "rubric" on screen), a **score** written "68 of 100" with "up to 84 if claims hold" (never "68%", "68% match", "best" or "evidence score", AIV-P1-328). A person is an **applicant** until they have an account or are scored, and a **candidate** after. A load failure always reads "We could not load {thing}. Try again." Progress text ends with an ellipsis character ("Loading…", "Saving…"). No semicolons in copy: use a full stop or a comma, as the design canvas does. No year or promise the product cannot back. `packages/i18n/test/copy.test.ts` enforces these on the message catalogue. The full vocabulary, with the words each term replaces, is in [the glossary](docs/01-design/glossary.md).
