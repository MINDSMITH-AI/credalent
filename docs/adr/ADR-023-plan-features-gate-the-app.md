# ADR-023: How plan features gate the app (entitlements)

- **Status:** Proposed, 11 Dec 2026. Points 1, 5 and 6 are the owner's to decide; points 2, 3, 4, 7 and 8 are the developer's. It becomes Accepted when the owner confirms or changes points 1, 5 and 6 on #1367; the date and both deciders are then written here.
- **Ticket:** AIV-P5-038 (#1367), epic AIV-P2-E08 (#291). Gates AIV-P5-039 to AIV-P5-045 (#1353 to #1359).
- **Extends:** AGENTS.md 1.8 (paying never changes ranking) and its architecture test. Changes no other rule.

## Context

Artboards 5.1 to 5.3 draw a five-step model: a **feature master**, **plans** that pick features and set limits, **subscriptions** that add add-ons and agreed overrides for one workspace, **entitlements** worked out per workspace, and the **main app**, where routes, buttons, emails and the API show, lock or limit. The master holds 14 features in 6 groups, such as `core.seats` (a limit), `evidence.checks` (a monthly quota, AED 5 each above it), `interviews.live` (on, off or add-on) and `packs.client` (on or off).

Gating the app on a paid plan touches the safety rules: paying never changes ranking (1.8), thin evidence is a gap and never a lower score (1.6), lower-ranked candidates stay visible (1.5). The pilot has every feature on and shows no price (#703). The billing module is AIV-P4-001 (#164). Operator work is paused until the pilot gate (CLAUDE.md); this decision records the rules so the build tickets do not invent them.

## Decision

1. **During the pilot, one switch in the check.** While `PILOT_MODE` is on, the entitlement check grants every key, applies no limit or quota, and nothing shows a price, plan or upgrade note. The switch lives inside the one check (point 8), not at call sites, so a call site cannot forget it. The billing pages are not found in the pilot (AIV-P5-039 to AIV-P5-041).
   _Owner decides._
2. **A key the master does not know: it does not compile, and at run time it is refused.** Keys are a typed constant list in the billing contract, so code that asks for an unknown key fails typecheck. An architecture test (AIV-P5-042) checks that every key a route declares is in the seeded master. At run time an unknown key fails closed: 403 `feature_not_in_plan`, and the log line carries the key name only. Fail open was rejected: a typo would give a feature away.
3. **When the entitlement read fails, the request fails like any other.** The database being unreachable shows the normal error state. There is no special open or closed path, and nothing keeps a "granted" beyond the cache in point 4.
4. **Cache: per request first, a short per-workspace cache only when measured.** Entitlements are worked out once per request and reused within it. An in-process cache per workspace with a time-to-live and a version bump on change comes only after a measurement shows the need; a shared cache is not planned. Either way a change takes effect within 60 seconds. A scheduled change (a plan change "for 1 January", an override's end date) is evaluated at read time against the injected `Clock` (AGENTS.md 3.9), so no job has to run for it to apply.
5. **A limit or quota never touches a candidate.** _Owner decides._
   - At a monthly quota, new work waits or is billed, as the plan says: new CVs wait in a queue, and an evidence check not run shows "Not inspected yet". Where the plan sells overage (evidence checks at AED 5 each), the work runs and is billed above the quota.
   - A limit or quota never lowers a backed score, never hides, reorders or removes a candidate already in the workspace, and never stops a person recording a decision.
   - At the seat limit there is no new invitation; existing members keep access.
   - A locked page shows a locked state with an upgrade note, never an error page. A locked button looks locked before anyone clicks it, and reads the same entitlements as the page.
   - A locked API call answers 403 `feature_not_in_plan`; a reached quota answers 429 `quota_reached`.
6. **A downgrade or an ended override locks only new actions.** _Owner decides._ Data already created stays readable. A change to a plan applies to existing subscriptions at their next renewal unless the operator chooses "now" (artboard 5.2). An override ends on its end date and the plan value comes back.
7. **The architecture rule is extended.** The test `paying-never-changes-ranking` (`tests/architecture/src/boundaries.test.ts`, rules in `tests/architecture/src/rules.ts`) already stops assessment, jobs, evidence, intake, interviews, decisions and the assistant importing `billing`. AIV-P5-042 (#1356) keeps that list, adds `ranking` and any module that scores or orders candidates as they appear, and adds a check that no scoring or ranking function takes an entitlement, plan or quota value as an argument. Entitlements are checked at the edge (route, server action, API, worker job intake), never inside a score.
8. **The billing module owns it, and only operators change it.** `billing` owns the master, plans, subscriptions and the one check every module calls. Its records are platform data keyed by opaque workspace ids and hold no personal data, so they follow [ADR-012](ADR-012-operator-console.md) point 6 (read as aggregates and opaque ids, no bypass of tenant policies). Only a `platformOperator` changes them; each change is audited in `audit.platform_entry` with actor, time and reason, and the audit write is the last statement (AGENTS.md 3.6).

Feature keys never change once a plan uses them; renaming a feature changes its label only (artboard 5.1).

## Consequences

- **Build tickets follow this ADR.** AIV-P5-039 (#1353) to AIV-P5-045 (#1359) are amended where they differ, and AIV-P4-001 (#164) states which part of the billing contract it builds: the typed key list and the one check. Until the owner accepts, they build nothing that depends on points 1, 5 or 6.
- **Intake cannot import `billing`.** A quota that holds new CVs (point 5) is therefore applied by the composition root, which calls the check and tells intake only to queue, never why. AIV-P5-043 (#1357) settles the mechanism and keeps intake free of any plan value.
- **One more thing to read on every request.** The per-request memo keeps it to one read. If it shows up in a measurement, point 4's cache is the next step.
- **Owner decisions record the product rules; the code never decides them.** A pilot customer sees no plan, price or lock, whatever is stored.
