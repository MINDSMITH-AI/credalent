# ADR-031: The business dashboard: figures worked out from the records, costs typed by an Owner, profit for Owners only

- **Status:** Proposed, 26 Dec 2026. Decider: the owner, who asked for the dashboard on 26 Dec 2026; points 2 and 4 are our defaults, which the owner can change.
- **Ticket:** AIV-P2-222 (#1986), epic [#1985](https://github.com/MINDSMITH-AI/credalent/issues/1985)
- **Extends:** [ADR-012](ADR-012-operator-console.md) (platform metadata only) and [ADR-029](ADR-029-team-model.md) (roles)

## Context

The owner wants sales, profit, customers, visits and support in one place. Subscriptions, plans and support requests are stored. Costs, cash, visits and paid Plus members were not.

## Decision

1. **Figures are worked out when read**, from subscriptions, Plus members and support requests. No monthly copy is stored, so a late change corrects every page.
2. **An Owner types what no system knows:** a month's costs, bank balance, marketing spend and goals. Each save is audited with the month and a reason, never the amounts: Admin, Quality and View only read the log and may not see profit.
3. **A figure with no record reads "Not yet available"**, never 0. Late invoices wait for #1373 to #1378. Paid Plus members come from Stripe's verified events (AIV-P2-228), so there are none until payments are on.
4. **`business.money` (profit, cash, costs) is the Owner's alone.** `business.view` covers the rest. The server leaves out what a role may not see.
5. **During the pilot** only Pilot, How people come and Support exist, with no price (#703).
6. **Visits are counts** by day, audience and source word. No cookie, address or person is stored.
7. **Example rows are marked and never shown.** They exist in dev and test only. Every business page counts real rows only (owner, 29 Dec 2026, AIV-P1-770); before that a page showed them under a banner that could turn them off.
8. Assessment and ranking never read any of it (AGENTS.md 1.8).
9. **No stored link leads from a Plus member's row to a deleted account.** `billing.plus_member` has a random id, days, a price and no account id. While Plus runs, only the candidate's own subscription row (row-level security) holds that id, which is how a renewal or a repeated event finds the same row; it is dropped when Stripe ends the subscription, at the latest when the account is deleted, and the member's row stays. While there are few members, its days could still be matched to billing and audit records kept under the account id. Buying Plus again later is a new member. A complimentary Plus writes nothing. (AIV-P2-228)

## Consequences

Every subscription is read for each page: fine to a few hundred companies, after which a monthly total is needed.
