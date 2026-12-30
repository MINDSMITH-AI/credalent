# ADR-023: How plan features gate the app (entitlements)

- **Status:** Accepted, 11 Dec 2026. The owner accepted points 1, 5 and 6 as proposed (on #1367); points 2, 3, 4, 7 and 8 are the developer's; extended 23 Dec 2026 (points 9 to 15) and again that day (points 16 to 20).
- **Ticket:** AIV-P5-038 (#1367), epic AIV-P2-E08 (#291). Gates AIV-P5-039 to AIV-P5-045 (#1353 to #1359).
- **Extends:** AGENTS.md 1.8 (paying never changes ranking) and its architecture test. Changes no other rule.

## Context

Artboards 5.1 to 5.3 draw a five-step model: a **feature master**, **plans** that pick features and set limits, **subscriptions** that add add-ons and agreed overrides for one workspace, **entitlements** worked out per workspace, and the **main app**, where routes, buttons, emails and the API show, lock or limit. The master holds 16 features in 7 groups, such as `core.members` (a limit), `evidence.checks` (a monthly quota, AED 5 each above it), `interviews.live` (on, off or add-on) and `packs.client` (on or off).

Gating the app on a paid plan touches the safety rules: paying never changes ranking (1.8), thin evidence is a gap and never a lower score (1.6), lower-ranked candidates stay visible (1.5). The pilot has every feature on and shows no price (#703). The billing module is AIV-P4-001 (#164). Operator work is paused until the pilot gate (CLAUDE.md); this decision records the rules so the build tickets do not invent them.

## Decision

1. **During the pilot, one switch in the check.** While `PILOT_MODE` is on, the entitlement check grants every key, applies no limit or quota, and nothing shows a price, plan or upgrade note. The switch lives inside the one check (point 8), not at call sites, so a call site cannot forget it. The billing module cannot read the app's environment, so each composition root (web and worker) passes the pilot flag into the check; today only the web app has `PILOT_MODE`, so AIV-P5-042 (#1356) gives the worker the setting in its Bicep. The billing pages are not found in the pilot (AIV-P5-039 to AIV-P5-041).
   _Owner decides._
2. **A key the master does not know: it does not compile, and at run time it is refused.** Keys are a typed constant list in the billing contract, so code that asks for an unknown key fails typecheck. An architecture test (AIV-P5-042) checks that every key a route declares is in the seeded master. At run time an unknown key fails closed: 403 `feature_not_in_plan`, and the log line carries the key name only. Fail open was rejected: a typo would give a feature away.
3. **When the entitlement read fails, the request fails like any other.** The database being unreachable shows the normal error state. There is no special open or closed path, and nothing keeps a "granted" beyond the cache in point 4. Why: failing open would give features away during an outage, failing closed would add a second error path, and the normal error state already covers it.
4. **Cache: per request first, a short per-workspace cache only when measured.** Entitlements are worked out once per request and reused within it. An in-process cache per workspace with a time-to-live and a version bump on change comes only after a measurement shows the need; a shared cache is not planned. Either way a change takes effect within 60 seconds. With the per-request memo nothing needs invalidating, so the bound holds trivially; the version bump matters only for the later cache. A scheduled change (a plan change "for 1 January", an override's end date) is evaluated at read time against the injected `Clock` (AGENTS.md 3.9), so no job has to run for it to apply.
5. **A limit or quota never touches a candidate.** _Owner decides._ Why: a score that moved with what a recruiter pays would break AGENTS.md 1.8, a candidate dropped for thin evidence would break 1.6, and hiding lower-ranked candidates would break 1.5.
   - At a monthly quota, new work waits or is billed, as the plan says: new CVs wait in a queue, and an evidence check not run shows "Not inspected yet". Where the plan sells overage (evidence checks at AED 5 each), the work runs and is billed above the quota.
   - A limit or quota never lowers a backed score, never hides, reorders or removes a candidate already in the workspace, and never stops a person recording a decision.
   - At the seat limit there is no new invitation; existing members keep access.
   - A locked page shows a locked state with an upgrade note, never an error page. A locked button looks locked before anyone clicks it, and reads the same entitlements as the page.
   - A locked API call answers 403 `feature_not_in_plan`; a reached quota answers 429 `quota_reached`.
6. **A downgrade or an ended override locks only new actions.** _Owner decides._ Data already created stays readable, because a customer who stops paying still owns the records and the candidates in them (AGENTS.md 1.5, 1.9). A change to a plan applies to existing subscriptions at their next renewal unless the operator chooses "now" (artboard 5.2). An override ends on its end date and the plan value comes back.
7. **The architecture rule is extended.** The rule `paying-never-changes-ranking` (`tests/architecture/src/rules.ts`, checked by `tests/architecture/src/boundaries.test.ts`) already stops assessment, jobs, evidence, intake, interviews, decisions and the assistant importing `billing`. AIV-P5-042 (#1356) keeps that list, covers any module split out later to score or order candidates (ranking lives in `assessment` today), bans the `billing` schema and table names in scoring and ranking files so a direct query cannot get round the import rule, and adds a check that no scoring or ranking function takes an entitlement, plan or quota value as an argument. Entitlements are checked at the edge (route, server action, API, worker job intake), never inside a score.
8. **The billing module owns it, and only operators change it.** `billing` owns the master, plans, subscriptions and the one check every module calls. Its records are platform data keyed by opaque workspace ids and hold no personal data, so they follow [ADR-012](ADR-012-operator-console.md) point 6 (read as aggregates and opaque ids, no bypass of tenant policies). Only a `platformOperator` changes them; each change is audited in `audit.platform_entry` with actor, time and reason (required for every billing action; the action list there needs a migration), and the audit write is the last statement (AGENTS.md 3.6). A change to one workspace's subscription, add-on or override is also written to that workspace's `audit.entry` in the same transaction, as [ADR-012](ADR-012-operator-console.md) point 8 requires.
9. **A workspace without a subscription reads the default plan.** A workspace with no subscription, or whose subscription has ended, reads the plan an operator has marked as the default plan. Until a plan is marked, the check grants every key and applies no limit or quota, so turning pilot mode off never locks a workspace by accident. Built with AIV-P5-042 (#1356).
   _Owner, 23 Dec 2026._
10. **A value a plan does not hold.** A missing on/off switch reads Off; a missing limit or monthly quota applies none. This is also how a feature added to the master after a plan went on sale behaves. Plans are not versioned: the operator makes a new plan and moves workspaces to it (AIV-P5-057, #1366). AIV-P5-042 (#1356) and AIV-P2-177 (#1834) follow this one rule.
    _Owner, 23 Dec 2026._
11. **An unpaid invoice never locks a workspace by itself.** An operator ends a subscription after a preview, with a reason; from that day the workspace reads the default plan (point 9) and point 6 applies: only new actions lock.
    _Owner, 23 Dec 2026._
12. **Workspaces pay by invoice only.** There is no self-serve checkout or upgrade. The workspace admin's plan and usage page shows the plan, what it includes and usage, and says how to ask for a change. It shows no price and is not found in the pilot. Built by AIV-P5-080 at `/app/settings/plan`, for the workspace's Owner alone since [ADR-029](ADR-029-team-model.md) point 9 (`workspace.plan`); an upgrade note links there for the Owner only, and the CVs-read figure reads "Not yet available" until AIV-P2-177 counts it.
    _Owner, 23 Dec 2026._
13. **`api.access` does not cover the ChatGPT and Claude connector** (`/api/mcp`, [ADR-021](ADR-021-recruiter-chosen-chatgpt-and-claude.md)). The connector gets its own on/off key, added by the ticket that wires the remaining routes (AIV-P5-070, #1390).
    _Owner, 23 Dec 2026._
14. **`evidence.authorship` stays a key and never locks anything.** It is in every plan and is declared on its route, because a score cites it (AGENTS.md 1.6).
    _Owner, 23 Dec 2026._
15. **Candidate Plus stays a separate model:** one plan and one price in code, not driven by the feature master, until a second candidate plan exists.
    _Owner, 23 Dec 2026._
16. **One evidence check is one applicant on one job**, counted the first time their evidence is checked, in the workspace's month. Re-runs (a scoring guide re-approval, a new source, a resolved contradiction, a platform re-read) and talent-match runs on non-applicants never count, and a re-run is never held.
    _Owner, 23 Dec 2026._
17. **A trial that ends without a subscription has no pause:** the workspace reads the default plan (point 9), and nothing is refused, hidden, reordered or deleted because a trial ended. The workspace's admins are told; the operator console shows it.
    _Owner, 23 Dec 2026._
18. **A plan on sale stays frozen.** A price change is AIV-P5-072 (#1388); any other change is a new plan and moving workspaces to it (AIV-P5-057).
    _Owner, 23 Dec 2026._
19. **When an agreed override ends, nothing runs:** the plan's value applies again when read, and the end date is in the audit entry written when it was agreed.
    _Owner, 23 Dec 2026._
20. **The connector's key is `api.connector`.** Plans saved before it existed hold no value for it and read it Off (point 10); the way back is a new plan with the default mark moved, or an agreed override.
    _Owner, 23 Dec 2026._
21. **A trial an operator starts has 3 places while it runs** (AIV-P5-056): `core.members` reads the workspace's `trial_seats` in place of the default plan's count. Applied by the web app's guard and the worker's confirmed-list invitations, never in the pilot; when the trial ends, point 17 holds.
    _Developer, 28 Dec 2026; the owner to confirm._
22. **A plan or a subscription made by mistake is soft-deleted: hidden, never erased** (AIV-P2-240, #2127; owner, 30 Dec 2026). Each keeps who, when and why, and its audit entry.
    - A deleted plan leaves the lists and every picker. Workspaces already on it keep it, with their terms, renewals and invoices. The default plan cannot be deleted. A restored plan is a draft, and one that was ever on sale stays frozen (point 18): it can be put on sale again, not edited.
    - A deleted subscription counts nowhere: the workspace reads the default plan at once (or the trial that subscribing cleared, if it still runs), and its draft invoices are hidden with it. It is refused once any invoice of it holds a number ([ADR-032](ADR-032-workspace-tax-invoices.md) point 3): end it instead. It can be restored while the workspace has no other subscription.
    - A planned end whose day has not arrived can be taken back.
    - The same permission as creating or ending the thing (`plans.manage`, `subscription.change`), with a reason.

23. **Billing days are Gulf calendar days** (UTC+4, `gulfDay` in `@credalent/i18n/gulf-day`), as an invoice's issue day and its VAT already were (AIV-P2-241, #2126); the subscription month an invoice covers was not. A subscription's start, end, renewal, seat and plan change days, an override's and a complimentary Plus's last day, and a trial's end and days left are all read and written on it: each starts and stops at Gulf midnight (20:00 UTC).
    - **Stored days are not migrated.** A `date` written before this reads as a Gulf day, so what it starts or ends now does so four hours earlier than before. One written between 00:00 and 04:00 Gulf holds the day before the Gulf day it was made on: that subscription's renewal and invoice days stay counted from it, and that trial ends on it. A change's recorded day is read from its stored time, so a change superseded by one recorded between 00:00 and 04:00 Gulf on the superseded change's own due day now counts as applied: an add-on it ended stays ended.
    - **A trial's end is a day, not a stored time.** A complimentary Plus stores a time: a new one ends at Gulf midnight after its last day; one granted before keeps its stored time and runs to 04:00 Gulf the next day.
    - **The audit entry of a paid Plus change** records `subscriptionEndsOn` as the Gulf day of Stripe's period end, the day the business dashboard counts the member out; Stripe's time itself is stored as sent.
    - **Still UTC on purpose:** the audit log's days, AI token use per day, Stripe's own times (a paid Plus period) and an operator's last day of access ([ADR-029](ADR-029-team-model.md)). A meter's month is the workspace's own time zone (point 16).
      _Owner, 30 Dec 2026._

`data.location` leaves the feature master: every workspace's data is in UAE North ([ADR-033](ADR-033-data-location-uae-north-only.md)).

Feature keys never change once a plan uses them; renaming a feature changes its label only (artboard 5.1).

## Consequences

- **Overage is recorded only for a plan that sells it, at that plan's price** (AIV-P5-081, #1845: a plan stores whether it sells evidence checks above its quota and the price of one). Nothing bills it until AIV-P5-047 (#1374).
- **A plan change applied "now" has no proration** (owner to decide before real billing).
- **Build tickets follow this ADR.** AIV-P5-039 (#1353) to AIV-P5-045 (#1359) are amended where they differ, and AIV-P4-001 (#164) states which part of the billing contract it builds: the typed key list and the one check. Until the owner accepts, they build nothing that depends on points 1, 5 or 6.
- **Intake, evidence and interviews cannot import `billing`.** A quota that holds new CVs, an evidence check over quota or a locked live interview (point 5) is therefore applied by the composition root, which calls the check and tells the module only what to do, never why. AIV-P5-043 (#1357) settles the mechanism and keeps these modules free of any plan value.
- **The worker gets the same guard as the web app,** built with AIV-P5-043 (#1357), since worker job intake is an edge (point 5).
- **One more thing to read on every request.** The per-request memo keeps it to one read. If it shows up in a measurement, point 4's cache is the next step.
- **Owner decisions record the product rules; the code never decides them.** A pilot customer sees no plan, price or lock, whatever is stored.
- **The usage meters are the one exception to point 8's platform data** (AIV-P5-045, #1359): `billing.usage_item`, `billing.usage_meter` and `billing.inbox` are workspace-owned with forced row-level security, and invoicing reads them one workspace at a time, in that workspace's scope.
