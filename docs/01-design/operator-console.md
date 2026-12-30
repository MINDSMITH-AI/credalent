# Operator console: design spec

The operator console (`/ops/**`, [ADR-012](../adr/ADR-012-operator-console.md)) now has twenty artboards in the claude.ai canvas (`A*.dc.html`, listed under "Platform admin" in [`screens.md`](screens.md)); they are the layout and copy spec for those screens. This file still governs the tokens, density and states below, and any screen the artboards do not draw, until the operator tickets (paused, epic AIV-P1-E09) re-port each screen from its artboard. It applies the Case file ([DESIGN.md](../../DESIGN.md)) to an Operate surface: the people who run Credalent scan, compare and act, so the console borrows the recruiter app's vocabulary and adds nothing decorative. Ticket: AIV-P2-040.

Every colour, size and radius below is a Case file token (`--text`, `text-meta`, `rounded-card`), never a raw value.

## Principles

- **Ink does the work.** The highlighter (`--hl`) is not used anywhere in the console: it marks cited evidence, and the console shows none.
- **Platform metadata only.** No page shows a candidate, a member's name or contact, a score or rubric content (ADR-012 point 7).
- **Every number states its basis** with the shared `ValueBasis` marker (Observed, or Not yet available, never an invented 0).
- **Status always travels with an icon and a word** (`StatusBadge`): Active (ok), Waiting for approval (info), Suspended (warn), Not approved (err).
- **Every change is previewed.** Operator actions open the shared preview-confirm card, with a reason of at least 10 characters where the action needs one. Every change is audited (ADR-012 point 8).
- Motion: 150 ms (`duration-motion`) `cubic-bezier(.16,1,.3,1)` on named properties only (`transition-colors`), off under `prefers-reduced-motion`.

## Shell (`features/ops/components/OpsShell.tsx`)

- **Grid:** `lg:grid-cols-[16rem_minmax(0,1fr)]` (sidebar and main column from the `lg` breakpoint), `bg-bg` behind; below `lg` the sidebar stacks above the page.
- **Sidebar** (`bg-surface`, `border-e border-border`, sticky, full height):
  - Wordmark "Credalent operations" in `font-display text-section`, and under it the **"Operator" tag**: ink (`bg-action text-on-action`, `rounded-tag`), a shield icon and the word, so no page reads as the recruiter app.
  - Section list in groups (`A-Notify.dc.html`, AIV-P2-221), each a `text-eyebrow` heading that names its list, in the order an operator works (owner, 27 Dec 2026; the artboards put Audit log and Team under Platform and Subscription last): Platform (Overview, Business), Customers (Workspaces, Approvals with how many wait), Subscription (Billing, Invoices, Transactions, Plans; only while the pilot is off), Messages (Support with its open count, Notifications), Trust (Moderation), Quality (Master data, Scoring quality), Administration (Team, Audit log). One icon per section (`size-4.5`, `currentColor`). The current section is `aria-current="page"`: `bg-brand-subtle text-brand-text font-bold`. Targets `h-9` with a mouse, with no gap between a group's items, and 44 px on touch (owner, 27 Dec 2026: the menu is long and grows).
  - A page that is not built is not listed, and a group with no page this operator's role may open is left out, heading included. The page's own ticket adds it to its group (`OPS_NAV_GROUPS` in `features/ops/domain/ops.ts`).
  - The logo stays at the top while the links scroll under it on a short window (AIV-P1-759).
  - **Under the top bar's avatar** (owner, 27 Dec 2026, AIV-P1-759; the artboards draw it at the sidebar's foot): the avatar is a button that opens a panel with the signed-in operator's own name and email (never a list of operators, ADR-012 point 1) and "Sign out". The bar also holds the icon-only theme switch (`Button variant="ghost" size="iconOnly"`) ("Switch to dark theme" / "Switch to light theme" as its accessible name).
- **Main:** full width beside the sidebar, the shared gutter `px-[clamp(1rem,3vw,2rem)]` (16 px on a phone, 32 px from about 1070 px up, as the recruiter app, AIV-P1-309), `pt-8 pb-14`; skip link to `#content`.

## Page header (`features/shell/components/PageHeader.tsx`)

- Breadcrumb on pages below one the side menu opens, starting at that menu section as a link ("Master data / Skills / Add a skill", "Plans / Create a plan", "Notifications / Write a message"); a page the menu opens has none (owner, 27 Dec 2026, AIV-P1-764: the artboards' "Operations", "Billing" and "Billing and plans" roots are gone). The title is the menu's word ("Plans", "Version history").
- No filler text (AIV-P1-764): no line that only restates a title, on a header, an editor card or a hub card; no explainer card on Feature master and no rule cards under the Team list, which the artboards draw. Hints that state a rule, what is logged or what a save does stay.
- Title `h1` in `font-display text-section` (owner, 27 Dec 2026, AIV-P1-763: the console's `PageContainer` is `compact`; the artboards draw `text-title`).
- **Description:** a record's own facts under its title (detail: status, type, Synthetic; a kit's status), the rule a form must state (a plan starts as a draft), and on Business only Sales' "Amounts are before VAT." and What if's "Nothing here changes a real price." A list page has no line under its title.
- **Width:** the page takes the whole width beside the side menu, with the shared gutter; no 1600 px cap, so a table reaches the window's edge.
- **Actions** on the right, wrapping under the title on narrow screens; 36 px with a mouse, 44 px on touch. At most one primary button per view (DESIGN.md); operator status changes are secondary buttons that open the preview-confirm card.

## Stat tile (`Kpi`, `@credalent/ui`)

- The Credalent Blue `.cr-kpi` card: `rounded-card border bg-surface p-6 shadow-1` (docs/01-design/credalent-blue/components/Kpi).
- Label `text-label text-text-2`; figure `text-metric tabular-nums`; the `ValueBasis` marker beside it (required by type).
- Optional detail line (`text-meta text-text-2`: what the figure rests on, "Oldest waiting 2 days") and one link at the foot ("View approvals").
- No figure: "Not yet available" in words with its marker, never 0. Never coloured by good or bad.
- Tiles sit in a responsive grid (`sm:grid-cols-2 xl:grid-cols-4`). They are not the page's structure: a dashboard leads with what needs an operator's decision (see Home), as the recruiter Value dashboard leads with "Needs a human decision".

## Tables (`DataTable`, `@credalent/ui`)

- Caption (screen-reader name), column headers, the first cell links to the record (no prefetch where opening is audited).
- Numbers right-aligned with tabular figures; dates show their time zone in the header ("Created (Asia/Dubai)").
- Pagination in the footer: "Page 1 of 3", Previous page, Next page (compact buttons).
- Search above the table is a `<search>` form; the query travels in the request body, never the URL.

## States

| State   | What it shows                                                                                                    |
| ------- | ---------------------------------------------------------------------------------------------------------------- |
| Empty   | One sentence and what happens next ("No workspaces are waiting for approval."), in the table body.               |
| Loading | The route's `loading.tsx` skeleton in the table's shape, `aria-busy`, and a status line ("Loading workspaces…"). |
| Error   | "We could not load … Try again." with a "Try again" button (`error.tsx` or the table's error slot).              |
| 403     | The shared forbidden page; it never names the console or shows its frame.                                        |

## Detail layout (workspace)

- Header: breadcrumb, name, tags (status, type, Synthetic), the status change action on the right.
- Two columns from `lg` (`lg:grid-cols-[minmax(0,1fr)_22rem]`): the main column holds the working sections (AI token use with today's share of the budget as a neutral ink bar, the 7-day table, the budget form); the side column holds **Platform facts** (term left, value right, one row per fact, `divide-y`) and **Operator actions** as a timeline (dot and rule in ink, newest first, each with its reason). One column below `lg`.

## Home (AIV-P2-051)

- Header "Credalent operations" with a one-line summary.
- First, **Needs an operator**: rows with an icon, what is waiting and a link (workspaces waiting for approval, oldest first; workspaces near their AI budget; a failed master data eval).
- Then a row of stat tiles: workspaces by status, AI tokens today against budgets, approval mode on or off. Each tile links to the filtered list.
- Built (AIV-P2-051): the stat tiles for workspaces by status, AI tokens today and the live master data version. Not yet: the "Needs an operator" rows and the approval-mode tile.

## Master data layout (AIV-P2-045 to 047, 135 to 137)

Operators see the catalogue (ADR-013) as **Master data**; code and database names stay "catalogue". Old `/ops/catalogue` URLs redirect.

- **Lists:** `/ops/master-data` has a card for each list with its count. An Owner outside the pilot also has Feature master and Countries and VAT there, not in the side menu (owner, 29 Dec 2026, AIV-P1-770). A pack opens at `industry-packs/[key]` with its competencies. There are no regions or regional hints (AIV-P2-137, AIV-P1-770).
- **A save is live** to recruiters at once: no draft banner, publish or discard. A save from an older page is refused with "Reload".
- **Rows** carry a status word and icon: Live or Deleted. Icon buttons for Edit and Delete, each with an accessible name and hover title; Delete takes a second press, is soft (the row stays, jobs keep it) and a deleted row has no actions.
- **Entry form** in a dialog, the entry's meaning, evidence and levels as labelled fields; the fairness check's message under the field it refers to.
- **Evaluations:** "Run the eval" on the live version, a check that blocks nothing, then past runs, read-only (asked at, by, version, result, tokens).
- Icons are `lucide-react`.
- **Version history** (AIV-P2-050) at `/ops/master-data/versions`, linked from each page's header: a table of published versions, newest first, 20 a page (version, published at with its time zone, published by, reason, change counts, eval status with icon and word); `/ops/master-data/versions/N` shows the version's facts, the same diff list against the version before ("First version" for version 1) and its entries, read-only.
