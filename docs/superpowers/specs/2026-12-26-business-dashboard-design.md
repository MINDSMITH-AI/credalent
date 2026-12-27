# Business dashboard: design

Approved by the owner on 26 Dec 2026 ("yes, let's build everything", with example data in dev and some plans).

## Intent

The owner opens one place in the operator console and sees how the business is doing: sales, profit, customers, how people come, support, and what changes if something moves. Artboards `A-Biz`, `A-BizSales`, `A-BizProfit`, `A-BizCust`, `A-BizFunnel`, `A-BizSupport`, `A-BizWhatIf`, `A-BizReport`, `A-BizPilot` (canvas row 11), at `/ops/business/*`.

## Rules

- Every figure is worked out from stored records or reads "Not yet available" (AGENTS.md 1.7). No figure is written into the code.
- Profit, cash, costs and what-if are the Owner's alone (`business.money`). Sales, customers, visits, support figures and the pilot page are for Owner, Admin, Sales, Marketing and View only (`business.view`). Checked on the server; hiding a tab is never the control.
- While `PILOT_MODE` is on, only Pilot, How people come and Support exist; the money pages are not found and no price is shown (#703).
- Platform metadata only (ADR-012 point 7): workspace names, counts, times and money. Never a candidate's name, email, score or file. Nothing here is read by assessment or ranking (1.8).
- Money is integer minor units in AED, before VAT. Months are calendar months in Gulf time.

## Where each figure comes from

- **Sales of a month:** the terms in force on its last day (or today) of every workspace subscription (plan, extra members, add-ons; a yearly price counts a twelfth), plus each paid Plus member at the Plus price without VAT. Trials and complimentary Plus count nothing.
- **Why sales changed:** each customer compared with the month before: new, more, less, left. The five numbers always add up to the closing figure.
- **Money that stays:** what last month's customers pay now, divided by what they paid then; new customers do not count.
- **Costs, bank balance, goals, marketing spend:** typed by an Owner, one form a month. A month without costs has no profit figure.
- **Customers:** companies and Plus members at month end, joined, left; a cohort table of who is still here.
- **Visits:** a count per day, audience and source word. No cookie identifier, IP address or person is stored.
- **Support:** the support index: counts, first answer, on time, rating (poor, fine, great), solved in one reply, who asks.
- **Pilot:** workspaces, live jobs, people who opened the workspace this week, days to the decision date (an Owner sets it).

## Not available until other work lands

- Late invoices and money to come in: #1373 to #1378. Card fees are typed as a cost until #167 and #168.
- Paid Plus members in real use: Stripe's webhook writes `billing.plus_member` (AIV-P2-228); until payments are turned on only example rows exist.
- "Would you tell a friend?": there is no survey. AI cost for each candidate: only tokens are stored.
- Sending the report by email: it carries sales figures outside the console, so it is its own decision. The page prints to PDF.

## Example data

`pnpm db:seed --business` (local, dev and test only) writes example plans, companies, subscriptions with a year of history, Plus members, visits, costs, goals, support requests and team members. Names are invented, emails use `@example.com` and nobody can sign in as them. Every example row is marked (`workspace.synthetic` or `example`), the pages say "Example numbers" whenever such rows are counted, and "Real numbers only" (`?real=1`) leaves them out. Subscriptions are never deleted (ADR-023), so examples are left out, not removed. Existing records are never changed.

## Approaches considered

1. **Work figures out from records when read (chosen).** One source of truth; correct after a late change. Reads every subscription, which is fine to a few hundred companies.
2. Store a monthly snapshot by a nightly job. Faster, but a second copy that can disagree, and no history before the first run.
3. A bought analytics product. Quick charts, but customer data leaves our systems and region (1.10).

## Delivery

One stack, four layers: base with Pilot and Support; money pages; visits, what-if and report; example data.
