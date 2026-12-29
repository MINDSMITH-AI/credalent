# ADR-033: Every workspace's data stays in UAE North, and data location is not sold

- **Status:** Accepted, 11 Dec 2026. Decider: the owner, on [#1365](https://github.com/MINDSMITH-AI/credalent/issues/1365).
- **Tickets:** AIV-P5-037 (#1365, the decision), AIV-P5-075 (#1400, this record); epic AIV-P2-E08 (#291)
- **Amends:** nothing. [AGENTS.md](../../AGENTS.md) 1.10 is unchanged and needs no new exception.

## Context

The console's artboards drew a "Data stored in" column with UAE and KSA rows, an Enterprise plan with "Choice of data location" and a `data.location` feature. Nothing stores a workspace's data anywhere but UAE North, and no record allows it.

The owner, 11 Dec 2026: "**option 3, narrowed.** Everything stays in UAE North and nothing is planned for Saudi Arabia now; Saudi will be decided later in its own ticket. "Choice of data location" and `data.location` are not sold and come off every board (see #1387). "Data stored in" is removed too, since it would always read the same."

## Options

| #   | Option                                                                                                       | Taken           | Why                                                                                                 |
| --- | ------------------------------------------------------------------------------------------------------------ | --------------- | --------------------------------------------------------------------------------------------------- |
| 1   | Everything in UAE North for every customer, until a second region is decided                                 | Rejected        | On its own it leaves the boards selling a choice that does not exist (#1365)                        |
| 2   | A second region in Saudi Arabia, chosen when a workspace is created                                          | Rejected        | Doubles the infrastructure, the AI deployment and the operations before any customer has asked      |
| 3   | Option 1 now, and a second region for a signed customer by its own record; the choice is not sold until then | Taken, narrowed | #1365 recommended it. The owner narrowed it: no Saudi region is planned at all until its own ticket |

## Decision

1. **UAE North holds everything of every workspace:** the database, Blob, queues, AI inference, backups, Key Vault and telemetry. Nothing is replicated elsewhere, and geo-redundant backup is off ([ADR-017](ADR-017-environments-and-telemetry.md) point 3).
2. **The named exceptions already in AGENTS.md 1.10 stand as they are:** AI inference in non-prod ([ADR-011](ADR-011-dev-ai-in-uae-north-global.md)) and a connector the workspace's admin turns on ([ADR-021](ADR-021-recruiter-chosen-chatgpt-and-claude.md)). This record adds none.
3. **Data location is not sold, or shown as a choice, column, field or filter.** No "Choice of data location" in a plan, no `data.location` in the feature master ([ADR-023](ADR-023-plan-features-gate-the-app.md)), no "Data stored in" column, field or filter.
4. **A workspace's data location cannot change,** because there is only one.
5. **No Saudi legal review was made,** because no Saudi data location is offered. This record does not say whether Saudi law lets a Saudi customer's candidate data be processed in the UAE; that is answered before Credalent sells there.
6. **Identity data is decided apart.** Where the pilot's sign-in directory lives is not decided: AIV-P0-908 (#244) was closed without a decision, and ADR-010 is not written. It must be decided before the pilot tenant is created; non-prod's directory sits in Europe (ADR-017 point 3).

## Consequences

- A second region needs its own ticket, a new ADR and a named exception in AGENTS.md 1.10.
- A customer who asks where their workspace's data is stored gets one answer, the United Arab Emirates, with the exceptions in points 2 and 6 said plainly.
