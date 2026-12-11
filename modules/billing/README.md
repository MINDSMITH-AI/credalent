# @credalent/billing

The only module that knows whether a candidate is on Free or Plus (AIV-P4-001). Other code imports only `@credalent/billing` (`BillingContract`, `Entitlements`, `PlusFeature`); apps build it with `createBilling(db, now)` from `@credalent/billing/composition`. **Paying never changes ranking** (AGENTS.md 1.8): `assessment`, `decisions` and `assistant` never import it (architecture rule `paying-never-changes-ranking`).

- **Table** (schema `billing`): `subscription`, primary key `candidate_account_id` (one per account, no workspace id), plan `free | plus`, status `active | cancel_at_period_end | ended`, `current_period_end`, Stripe ids. Row-level security `ENABLE` + `FORCE` with `candidateAccountPolicy` on `app.candidate_account_id`. Migrations are tracked in `migrations.billing`.
- **Contract:** `getEntitlements(sessionAccountId, candidateAccountId)` returns `{ plan, plusUntil?, features }`, or `null` when the two differ (the caller answers 403, nothing of the other plan is read). Active is Plus; `cancel_at_period_end` stays Plus until `current_period_end`; `ended` and no row are Free.
- **Server helper:** `requirePlus(feature)` in `apps/web/src/server/candidateBilling.ts` answers 401 with no candidate session and 403 "This is part of Plus" for Free; call it before queueing any work.
- **Ports only:** `StartCheckout` (AIV-P4-004) and `ApplyStripeEvent` (AIV-P4-005, never logs a payload). Nothing writes a subscription yet.
- **Price:** AED 49 a month, `PLUS_PRICE` in `domain/subscription.ts` (integer minor units). Shortcut: a constant until finance sets real prices (#230).
- **Not here:** assessment-independence proof (AIV-P4-002), Plans page (AIV-P4-003), Stripe payment, webhooks, cancel (AIV-P4-004 to 006); workspace plans, features and invoices (AIV-P5-027 onward).
- **Tests:** `src/domain/subscription.test.ts`; `tests/integration/src/billing.test.ts`.
