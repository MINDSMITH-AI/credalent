# Ranking sheet: Staff Backend Engineer

Rank every candidate (1 is the one you would put first), mark your top 3 and give one line of reason for each. Do this before you look at any result from Credalent. Candidates are listed by name.

## The job

Engineering, Riyadh, hybrid

Our ledger and settlement services carry every transaction we process and have outgrown the design they started with. We are hiring a staff backend engineer to redesign the core of them without a rewrite, one slice at a time, while they keep running.

You will set the technical direction, review the designs of the engineers around you, and be on the escalation path when something fails in production. We are looking for someone who has run a service with real traffic and can describe an incident they handled and what changed afterwards.

Success: After two quarters on the team, a core service they designed runs in production within its agreed latency and error budgets, and the team can change it safely.

| Competency | Evidence that counts | Weight | Level (1-5) | Type |
| --- | --- | --- | --- | --- |
| System design in production | A service they designed that runs in production, and the trade-offs they made | 35% | 4 | mandatory |
| Code quality and testing | Code they wrote, with its tests and review history | 20% | 4 | mandatory |
| Reliability and operations | Incidents they handled and the monitoring they set up | 25% | 3 | mandatory |
| Delivery with a team | Shipped work, with their part confirmed by a reference | 20% | 3 | mandatory |

| Candidate | Rank | Top 3 | One-line reason |
| --- | --- | --- | --- |
| adel-haroun | | | |
| bilal-sheikh | | | |
| carmen-ortega | | | |
| devika-sundaram | | | |
| emre-yildiz | | | |
| grace-mwangi | | | |
| jonas-weber | | | |
| salim-darwish | | | |

## adel-haroun

[CV as PDF](candidates/adel-haroun/cv.pdf)

### CV

### Adel Haroun
adel.haroun@example.com · +44 7700 900101 · Riyadh · https://adel.credalent.example

#### Summary
Backend architect with 12 years in payments and banking. Designed platforms processing billions in transaction value. Passionate about resilient distributed systems.

#### Experience
##### Principal Architect, a payment processor (2021 to now)
- Architected the company's event-driven ledger from the ground up
- Cut settlement latency by 90%
- Achieved 99.999% uptime
- Led a team of 25 engineers

##### Lead Engineer, a retail bank (2016 to 2021)
- Designed microservices migration of the core banking system
- Introduced domain-driven design across the organisation

#### Skills
Java, Kafka, PostgreSQL, Kubernetes, CQRS, event sourcing, saga patterns

### Document: portfolio.md

### Selected work

#### Event-driven ledger
A cloud-native, event-sourced ledger with CQRS projections. Highly scalable and resilient. Details are confidential.

#### Core banking modernisation
Strangler-fig migration of a monolith into over forty microservices. A transformational programme delivering significant business value.

### Repository: README.md

````

# design-patterns-notes
Notes on sagas, outbox and CQRS. Diagrams and short summaries; no runnable code.

````

### Repository: history.yaml

````

url: https://code.credalent.example/adel-haroun/design-patterns-notes
githubLogin: adel-credalent-example
authoredCommits: 4
totalCommits: 4
commits:
  - { date: 2024-02-03, author: adel-credalent-example, message: Initial notes }
  - { date: 2024-02-03, author: adel-credalent-example, message: Add saga diagram }
  - { date: 2024-02-10, author: adel-credalent-example, message: Fix typos }
  - { date: 2024-05-18, author: adel-credalent-example, message: Add CQRS summary }

````

### Round 1 interview

Interviewer: Tell me about a design of yours that is in production.

Adel: The event-driven ledger. Everything is an event, projections build the read models. It scales very well.

Interviewer: What did you trade off to get that?

Adel: Honestly, with the right architecture you do not need to trade much. You get consistency and scale.

Interviewer: How do you handle a projection that falls behind?

Adel: We have monitoring and the team handles it. At my level I focus on the direction.

Interviewer: Describe an incident you handled yourself.

Adel: There was a large outage once. I coordinated the stakeholders and made sure we communicated well. The root cause was infrastructure.

Interviewer: What changed afterwards?

Adel: We improved our processes and added more redundancy.

## bilal-sheikh

[CV as PDF](candidates/bilal-sheikh/cv.pdf)

### CV

### Bilal Sheikh
bilal.sheikh@example.com · +44 7700 900102 · Riyadh · https://bilal.credalent.example

#### Experience
##### Senior Backend Engineer, a logistics marketplace (2020 to now)
- Own the billing and payout service (Go, PostgreSQL), about 300 requests a second at peak
- Split invoice generation out of the monolith behind a feature flag, one tenant group at a time
- On the on-call rota; wrote the runbooks for payout failures

##### Software Engineer, a telecoms company (2016 to 2020)
- Built provisioning APIs in Java

#### Education
BSc Computer Science

### Document: design-note.md

### Design note: moving invoice generation out of the monolith
Author: Bilal Sheikh, March 2023

Goal: generate invoices in the billing service without stopping the nightly run.
Options: (a) rewrite billing, (b) dual write from the monolith, (c) outbox table in the monolith consumed by the new service.
Chosen: (c). Dual write was rejected because a crash between the two writes loses an invoice with no trace. Cost of (c): up to a minute of lag and one more table to prune.
Rollout: shadow mode for two weeks, comparing totals per tenant; then switch 5 tenants, then the rest. Rollback is the flag.
What shadow mode found: rounding differed for 3 tenants with tax-inclusive prices; fixed before the switch.

### Document: reference.md

### Reference from a former engineering manager (2020 to 2023)
Bilal reported to me for three years. He wrote the invoice split design and did most of the implementation, with one other engineer on the reconciliation report. He took payout incidents calmly and wrote them up the next day. He was less comfortable pushing back on product deadlines, and improved on that in his last year with me.

### Repository: README.md

````

# outbox-relay
Relays rows from a PostgreSQL outbox table to a queue. At-least-once: consumers must be idempotent on the event id. No ordering across aggregates.

````

### Repository: history.yaml

````

url: https://code.credalent.example/bilal-sheikh/outbox-relay
githubLogin: bilal-credalent-example
authoredCommits: 87
totalCommits: 94
commits:
  - { date: 2023-04-02, author: bilal-credalent-example, message: Claim rows with SKIP LOCKED so two relays never send the same event }
  - { date: 2023-04-09, author: bilal-credalent-example, message: Add crash-between-publish-and-mark test }
  - { date: 2023-05-14, author: bilal-credalent-example, message: Backoff and dead-letter after 10 attempts }
  - { date: 2023-08-20, author: bilal-credalent-example, message: Expose lag and dead-letter count metrics }

````

### Repository: relay_test.go

````

func TestCrashAfterPublishRepublishesSameID(t *testing.T) {
	r, q := newRelay(t, failMarkOnce())
	insert(t, "evt-1")
	r.Tick()
	r.Tick()
	require.Equal(t, []string{"evt-1", "evt-1"}, q.IDs())
}

````

### Round 1 interview

Interviewer: Tell me about a design of yours that is in production.

Bilal: Invoice generation. We could not stop the nightly run, so the monolith writes an outbox row in the same transaction and the billing service consumes it.

Interviewer: Why not call the service directly?

Bilal: A crash between our commit and the call loses the invoice and nothing tells you. With the outbox the worst case is a duplicate, and we dedupe on the event id.

Interviewer: What did it cost you?

Bilal: Lag, up to a minute, and a table we forgot to prune for two months until the query got slow.

Interviewer: An incident you handled?

Bilal: A bank file was rejected and payouts retried into a second rejection. I stopped the job, fixed the field format, and replayed. Afterwards we validate the file before sending and alert on any rejection.

Interviewer: How would you split a ledger?

Bilal: I would not split the writes first. Move reads and reports out, then one posting type at a time with a comparison. I have not done it at your size.

## carmen-ortega

[CV as PDF](candidates/carmen-ortega/cv.pdf)

### CV

### Carmen Ortega
carmen.ortega@example.com · +44 7700 900103 · Madrid, relocating to Riyadh · https://carmen.credalent.example

#### Experience
##### Staff Engineer, a digital bank (2019 to now)
- Led the redesign of the double-entry ledger's posting path without downtime
- Set the design review practice for four backend teams
- Incident commander rota

##### Senior Engineer, a payments gateway (2015 to 2019)
- Idempotent capture and refund APIs

#### Open source
Maintainer of a small ledger invariants library

### Document: design-note.md

### Posting path redesign (extract)
Author: Carmen Ortega, 2022

Problem: one balance row per account serialised all postings for large merchants; p99 posting time reached 1.8 s at peak.
Rejected: sharding by account (cross-shard transfers are the common case for us); eventual balances everywhere (card authorisation needs a strict available balance).
Chosen: append-only entries, strict balance only for accounts that need authorisation, bucketed balance rows for merchant accounts, a sweeper that folds buckets.
Migration: dual posting behind a flag, an hourly invariant job comparing old and new balances, cut over by account cohort over six weeks. p99 after: 140 ms.
Cost: reading a merchant balance now sums up to 32 rows, and the sweeper is one more thing to page on.

### Document: incident-review.md

### Incident review: duplicate settlement batch, June 2023
Commander and author: Carmen Ortega. Blameless.
A scheduler failover started two settlement runs. 212 merchants were queued twice; the bank cut-off had not passed, so no money moved twice. We cancelled the second file by hand.
Why: the run lock lived in memory. Fix: a unique index on (settlement date, merchant), so the database refuses the second batch. Also: alert when a run starts while another is open.
What went badly: it took 25 minutes to find who could cancel a bank file. That is now in the runbook.

### Document: reference.md

### Reference from a former head of platform
Carmen designed the posting path change and ran the cut-over; three engineers built it with her. Her design reviews are direct and written down. Some juniors found them hard going at first. I would hire her again.

### Repository: README.md

````

# ledger-invariants
Checks a double-entry ledger export: balanced transactions, no gaps in entry sequence, bucket sums equal balances. It cannot detect a correctly balanced posting to the wrong account.

````

### Repository: history.yaml

````

url: https://code.credalent.example/carmen-ortega/ledger-invariants
githubLogin: carmen-credalent-example
authoredCommits: 231
totalCommits: 268
commits:
  - { date: 2022-03-11, author: carmen-credalent-example, message: Property test that every transaction sums to zero per currency }
  - { date: 2022-09-02, author: carmen-credalent-example, message: Reject negative bucket after sweep; add concurrent sweep test }
  - { date: 2023-07-19, author: carmen-credalent-example, message: Review fixes from contributor PR on rounding }
  - { date: 2024-01-08, author: carmen-credalent-example, message: Document what the checker cannot detect }

````

### Repository: invariants_test.py

````

@given(transactions())
def test_every_transaction_balances_per_currency(tx):
    assert all(total == 0 for total in sums_by_currency(tx).values())

def test_concurrent_sweeps_never_lose_an_entry(db):
    post_many(db, 1000)
    run_in_parallel(sweep, sweep)
    assert balance(db) == expected(1000)

````

### Round 1 interview

Interviewer: Tell me about a design of yours that is in production.

Carmen: The posting path. Large merchants queued behind one balance row. We went to append-only entries with bucketed balances where authorisation does not need a strict number.

Interviewer: Why not shard?

Carmen: Most of our transfers cross accounts, so we would have traded a lock for a distributed transaction.

Interviewer: How did you know the new path was right?

Carmen: An hourly job compared balances. It caught a reversal that posted to the old path only. We fixed it and restarted that cohort's two weeks.

Interviewer: An incident?

Carmen: Two settlement runs after a failover. The lock was in memory, which I had approved in review. Now a unique index refuses the second batch.

Interviewer: How do you work with engineers who disagree with your review?

Carmen: I ask them to write the failure they think I am inventing. Sometimes they are right and I drop it.

## devika-sundaram

[CV as PDF](candidates/devika-sundaram/cv.pdf)

### CV

### Devika Sundaram
devika.sundaram@example.com · +44 7700 900104 · Bengaluru, relocating to Riyadh

#### Experience
##### Lead Engineer, an e-commerce company (2021 to now)
- Sole designer and author of the order settlement service
- Reduced reconciliation breaks from 400 a day to under 10
- Manage on-call for the team

##### Software Engineer, an IT services firm (2017 to 2021)
- Client projects in Java and Spring

### Document: portfolio.md

### Order settlement service
I designed and wrote the service alone over eight months. It matches bank statements to orders, retries safely and reports breaks to finance. Repository excerpt linked.

### Document: reference.md

### Reference from a current colleague, product manager
Devika joined the settlement work in its second year. The service was designed by the previous lead; Devika took it over, added the matching rules that cut most of the breaks, and runs on-call well. She explains things to finance patiently.

### Repository: MatchRuleTest.java

````

@Test void partialPaymentLeavesRemainderOpen() {
    var result = matcher.match(order("O-1", 10000), line("O-1", 4000));
    assertThat(result.openMinor()).isEqualTo(6000);
}

````

### Repository: README.md

````

# settlement-matcher
Matches bank statement lines to orders. Unmatched lines are breaks for finance to resolve.

````

### Repository: history.yaml

````

url: https://code.credalent.example/devika-sundaram/settlement-matcher
githubLogin: devika-credalent-example
authoredCommits: 58
totalCommits: 340
commits:
  - { date: 2020-06-14, author: settlement-team-lead, message: Initial service skeleton and matching engine }
  - { date: 2022-02-03, author: devika-credalent-example, message: Match on bank reference when order id is truncated }
  - { date: 2022-04-21, author: devika-credalent-example, message: Partial payment rule with tests }
  - { date: 2023-01-12, author: devika-credalent-example, message: Alert when breaks exceed daily threshold }

````

### Round 1 interview

Interviewer: Tell me about a design of yours that is in production.

Devika: The settlement matcher. It was already there when I took it over, and I redesigned the matching rules.

Interviewer: Your CV says you designed and wrote it alone.

Devika: The rules, yes. The base service was written before me. I should have put that more clearly.

Interviewer: What trade-off did you make in the rules?

Devika: We match loosely on reference only above a confidence score; below it, a person looks. More manual work, but no wrong matches posted.

Interviewer: An incident?

Devika: The bank changed a date format and everything became a break. I added a parser fallback and an alert on the break count.

## emre-yildiz

[CV as PDF](candidates/emre-yildiz/cv.pdf)

### CV

### Emre Yildiz
emre.yildiz@example.com · +44 7700 900105 · Istanbul

#### Experience
- Backend developer, a travel booking company, 2022 to now
- Junior developer, a web agency, 2020 to 2022

#### Skills
Node.js, MongoDB, Redis, Docker

### Document: portfolio.md

I work on the booking API. I added caching to search and fixed many bugs.

### Repository: README.md

````

# rate-limiter
Express middleware, token bucket in Redis. Fails open when Redis is down.

````

### Repository: history.yaml

````

url: https://code.credalent.example/emre-yildiz/rate-limiter
githubLogin: emre-credalent-example
authoredCommits: 12
totalCommits: 12
commits:
  - { date: 2023-11-04, author: emre-credalent-example, message: Token bucket middleware }
  - { date: 2023-11-05, author: emre-credalent-example, message: Move counters to Redis with a Lua script so refill is atomic }
  - { date: 2023-11-12, author: emre-credalent-example, message: Tests for burst and refill }

````

### Repository: limiter.test.js

````

it('refuses the 11th call in a burst of 10', async () => {
  for (let i = 0; i < 10; i++) expect(await take('k')).toBe(true);
  expect(await take('k')).toBe(false);
});

````

### Round 1 interview

Interviewer: Tell me about a design of yours that is in production.

Emre: The search cache. We cache results for two minutes, and the price is checked again at booking.

Interviewer: What did you trade off?

Emre: Sometimes a price on the list is old. We decided it is acceptable because booking checks again.

Interviewer: An incident you handled?

Emre: Redis restarted and the database got all the traffic. My senior handled it, I helped by adding request coalescing after.

Interviewer: Have you worked with a ledger or money movement?

Emre: No. I would like to learn it.

## grace-mwangi

[CV as PDF](candidates/grace-mwangi/cv.pdf)

### CV

### Grace Mwangi
grace.mwangi@example.com · +44 7700 900106 · Nairobi, relocating to Riyadh · https://grace.credalent.example

#### Experience
##### Senior Site Reliability and Backend Engineer, a mobile money operator (2018 to now)
- Run the transfer service, peak 2,000 requests a second
- Introduced error budgets and SLO alerts for transfers
- Led the response to the 2022 partial outage and the changes after it

##### Developer, a software consultancy (2014 to 2018)
- Billing integrations

### Document: incident-review.md

### Incident review: transfer timeouts, August 2022
Lead: Grace Mwangi.
A slow partner API held database connections open inside a transaction; the pool ran out and unrelated transfers failed for 41 minutes.
Actions taken: cut the partner off with a manual flag; drained; re-enabled.
Changes: no network call inside a transaction (lint rule and review checklist), per-partner concurrency limit and circuit breaker, alert on pool wait time, which would have fired 9 minutes earlier.
Open: partner status is still polled, not pushed.

### Document: reference.md

### Reference from a former team lead
Grace owned reliability for transfers. The limits and the alerting were hers, and she taught the team to write reviews. Service design was usually shared with our architect; Grace challenged it well but I would not call the core design hers.

### Repository: README.md

````

# partner-guard
Bulkhead and circuit breaker for outbound partner calls, with Prometheus alert rules in alerts/.

````

### Repository: breaker_test.go

````

func TestHalfOpenAdmitsOneProbe(t *testing.T) {
	b := openBreaker(t)
	clock.Advance(b.Cooldown)
	require.Equal(t, 1, concurrentAllows(b, 50))
}

````

### Repository: history.yaml

````

url: https://code.credalent.example/grace-mwangi/partner-guard
githubLogin: grace-credalent-example
authoredCommits: 142
totalCommits: 160
commits:
  - { date: 2022-09-10, author: grace-credalent-example, message: Per-partner bulkhead with bounded queue }
  - { date: 2022-09-24, author: grace-credalent-example, message: Half-open state lets one probe through; test the race }
  - { date: 2023-02-01, author: grace-credalent-example, message: Export breaker state and pool wait as metrics with alert rules }

````

### Round 1 interview

Interviewer: Tell me about an incident.

Grace: A partner slowed down and we held database connections while waiting for it. Everything failed, not just that partner.

Interviewer: What changed?

Grace: No calls inside transactions, a limit per partner, a breaker, and an alert on pool wait. The next time that partner slowed, only their transfers queued.

Interviewer: A design of yours?

Grace: The guard around partner calls, and the status reconciliation job. The transfer core was designed with our architect; I would say I shaped it, I did not author it.

Interviewer: What did the breaker cost?

Grace: We fail some transfers quickly that might have succeeded slowly. Product accepted that with a retry message.

Interviewer: How would you approach our ledger?

Grace: First the dashboards and budgets, so any slice we move can be judged. Then the slice with the clearest reconciliation.

## jonas-weber

[CV as PDF](candidates/jonas-weber/cv.pdf)

### CV

### Jonas Weber
jonas.weber@example.com · +44 7700 900107 · Berlin, open to relocation · https://jonas.credalent.example

#### Experience
##### Senior Software Engineer, a developer tools company (2019 to now)
- Core maintainer of the job scheduling engine (Rust)
- Wrote the storage layer and its fault-injection tests

##### Software Engineer, a games company (2016 to 2019)
- Matchmaking backend

#### Education
MSc Distributed Systems

### Document: design-note.md

### Scheduler storage: why a single writer
Author: Jonas Weber
We considered a consensus group per shard and a single writer with a fenced lease. We chose the lease: our customers accept 30 seconds of failover, and we can explain the failure modes of one writer to them. Fencing tokens are checked on every write so a paused old writer cannot commit. If a customer needs sub-second failover this decision is wrong and we would revisit it.

### Document: reference.md

### Reference from an open-source co-maintainer
Jonas is the most careful reviewer we have. His code is well tested. He works mostly asynchronously and alone on large pieces; I have not seen him lead a team delivery or carry a pager for a hosted service.

### Repository: README.md

````

# tickwork
Durable job scheduler. Exactly-once is not promised; handlers must be idempotent. See docs/failure-modes.

````

### Repository: fencing.rs

````

#[test]
fn stale_writer_is_refused_after_failover() {
    let (old, new) = sim.failover_while_paused();
    assert!(matches!(old.commit(job()), Err(Error::StaleEpoch)));
    assert!(new.commit(job()).is_ok());
}

````

### Repository: history.yaml

````

url: https://code.credalent.example/jonas-weber/tickwork
githubLogin: jonas-credalent-example
authoredCommits: 1104
totalCommits: 1820
commits:
  - { date: 2023-03-02, author: jonas-credalent-example, message: 'Fence writes with lease epoch; reproduce paused-writer bug in simulator' }
  - { date: 2023-06-17, author: jonas-credalent-example, message: Deterministic fault injection for torn writes }
  - { date: 2024-01-22, author: jonas-credalent-example, message: 'Review: ask for a test that fails without the fsync' }
  - { date: 2024-08-05, author: jonas-credalent-example, message: Migrate WAL format with read-old write-new for one release }

````

### Round 1 interview

Interviewer: Tell me about a design of yours that runs in production.

Jonas: The storage layer of our scheduler. Customers run it; we do not host it. Single writer with fencing instead of consensus.

Interviewer: Why?

Jonas: Fewer states to reason about. The price is failover time, and we document it.

Interviewer: An incident you handled?

Jonas: A customer lost jobs after a disk filled. I reproduced it in the simulator in a day; we had ignored an error on rename. I have not been woken at night for it, they operate it.

Interviewer: Have you changed a live system slice by slice?

Jonas: The log format. Read both, write new, remove the old reader a release later.

Interviewer: And leading others?

Jonas: I review a lot. I have not run a team.

## salim-darwish

[CV as PDF](candidates/salim-darwish/cv.pdf)

### CV

### Salim Darwish
salim.darwish@example.com · +44 7700 900108 · Jeddah · https://salim.credalent.example

#### Experience
##### Engineering Lead, an insurance technology company (2020 to now)
- Lead 6 engineers on the policy and premium collection services
- Designed the premium collection retry scheduler
- Moved the team to trunk-based delivery

##### Backend Engineer, a government contractor (2015 to 2020)
- Licensing APIs

### Document: design-note.md

### Premium collection retries
Author: Salim Darwish
Failed card collections were retried every hour, which got cards blocked. New schedule: retry on payday patterns, at most 4 attempts, stop on hard decline codes. Each attempt has an idempotency key of policy, period and attempt number, so a timeout followed by a retry cannot charge twice. Recovered premiums rose from 31% to 44% of failures over one quarter.

### Document: reference.md

### Reference from a former delivery manager
Salim led the team that shipped collections. He planned the slices and kept releases small. He designed the retry schedule with a data analyst. When incidents happened he was available, though write-ups were often late.

### Repository: README.md

````

# collect-retry
Schedules retries for failed premium collections.

````

### Repository: history.yaml

````

url: https://code.credalent.example/salim-darwish/collect-retry
githubLogin: salim-credalent-example
authoredCommits: 33
totalCommits: 51
commits:
  - { date: 2023-05-07, author: salim-credalent-example, message: Stop retrying on hard declines }
  - { date: 2023-05-21, author: salim-credalent-example, message: Idempotency key per attempt }
  - { date: 2023-06-04, author: team-member-a, message: Add payday schedule table }

````

### Repository: schedule_test.py

````

def test_hard_decline_is_never_retried():
    assert next_attempt(failure(code="stolen_card")) is None

def test_same_attempt_reuses_idempotency_key():
    assert key("P1", "2024-03", 2) == key("P1", "2024-03", 2)

````

### Round 1 interview

Interviewer: Tell me about a design of yours that is in production.

Salim: Collection retries. We were hammering cards hourly. We moved to four attempts around paydays and stop on hard declines.

Interviewer: Why a key per attempt and not per period?

Salim: The provider caches the response by key. With one key per period, the second real attempt would just return the first decline.

Interviewer: An incident?

Salim: A deploy sent reminders twice. We rolled back in ten minutes, and added a sent marker. I did not write it up until the next week.

Interviewer: How do you review others' designs?

Salim: We do a one-page note before anything over a week. I ask what happens if it runs twice.
