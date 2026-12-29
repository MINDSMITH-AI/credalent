# ADR-033: Every workspace's data stays in UAE North, and data location is not sold

- **Status:** Accepted, 11 Dec 2026. Decider: the owner, on [#1365](https://github.com/MINDSMITH-AI/credalent/issues/1365).
- **Tickets:** AIV-P5-037 (#1365, the decision), AIV-P5-075 (#1400, this record); epic AIV-P2-E08 (#291)
- **Amends:** nothing. [AGENTS.md](../../AGENTS.md) 1.10 is unchanged and needs no new exception.

## Context

The console's artboards drew a "Data stored in" column with UAE and KSA rows, an Enterprise plan with "Choice of data location" and a `data.location` feature. Nothing stores a workspace's data anywhere but UAE North, and no record allows it.

The owner, 11 Dec 2026: "**option 3, narrowed.** Everything stays in UAE North and nothing is planned for Saudi Arabia now; Saudi will be decided later in its own ticket. "Choice of data location" and `data.location` are not sold and come off every board. "Data stored in" is removed too, since it would always read the same."

## Options

| #   | Option                                                              | Taken           | Why                                                                                                     |
| --- | ------------------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------- |
| 1   | UAE North for every customer, for good                              | Rejected        | Closes the door on a customer who must have another location                                            |
| 2   | A second region in Saudi Arabia, chosen when a workspace is created | Rejected        | Doubles the infrastructure, the AI deployment and the operations before any customer has asked          |
| 3   | UAE North now; a second region only by its own later decision       | Taken, narrowed | Narrowed by the owner: no Saudi region is planned, not even for a signed customer, until its own ticket |

## Decision

1. **UAE North holds everything of every workspace:** the database, Blob, queues, AI inference, backups, Key Vault and telemetry. Nothing is replicated elsewhere, and geo-redundant backup is off ([ADR-017](ADR-017-environments-and-telemetry.md) point 3).
2. **The named exceptions already in AGENTS.md 1.10 stand as they are:** AI inference in non-prod ([ADR-011](ADR-011-dev-ai-in-uae-north-global.md)) and a connector the workspace's admin turns on ([ADR-021](ADR-021-recruiter-chosen-chatgpt-and-claude.md)). This record adds none.
3. **Data location is not sold or shown.** No "Choice of data location" in a plan, no `data.location` in the feature master ([ADR-023](ADR-023-plan-features-gate-the-app.md)), no "Data stored in" column, field or filter.
4. **A workspace's data location cannot change,** because there is only one.
5. **No Saudi legal review was made,** because no Saudi data location is offered. This record does not say whether Saudi law lets a Saudi customer's candidate data be processed in the UAE; that is answered before Credalent sells there.
6. **Identity data is decided apart.** Where the pilot's sign-in directory lives is AIV-P0-908 (#244), kept for ADR-010 and not decided yet; non-prod's directory sits in Europe (ADR-017 point 3).

## Consequences

- A second region needs its own ticket, a new ADR and a named exception in AGENTS.md 1.10.
- A customer who asks where their data is gets one answer: the United Arab Emirates.
