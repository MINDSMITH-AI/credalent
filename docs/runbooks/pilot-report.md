# Pilot report

AIV-P2-034 (pilot gate, #148). One section per exit criterion of the gate. This is a template filled with what is known on **6 Dec 2026**; the pilot team has not yet run a role, so every pilot figure reads "not yet available". Rules that apply to every figure here (AGENTS.md 1.7): it states its basis, one of **observed** (measured in the pilot), **baseline** (the team's own figure, entered by them), **projection**, or **not yet available**; nothing is estimated to fill a gap. Synthetic or consented data only; no candidate name, contact detail or document text goes in this file (AGENTS.md 1.1, 1.2).

The gate stays open until every section below says "met" with its evidence linked. Gate failure: this ticket stays open with the failing criterion named, and P3 tickets stay in Todo.

## Summary

| Criterion                                       | Status as of 6 Dec 2026                                         | Basis                  | Evidence     |
| ----------------------------------------------- | --------------------------------------------------------------- | ---------------------- | ------------ |
| 1. One role end to end by a pilot team          | Not met: only a solo run by one tester, with 5 blockers         | observed (solo run)    | to be filled |
| 2. J0 to J4 green on Azure dev                  | Not met: green in CI only; no recorded run against dev          | not yet available      | to be filled |
| 3. Interviews per completed hire, with baseline | Not met: no hire completed by a pilot team; no baseline entered | not yet available      | to be filled |
| 4. Audit trail complete for every decision      | Not met: export check not run                                   | not yet available      | to be filled |
| 5. No open MUST bug                             | Met on 6 Dec for the board's issues; re-check at the gate       | observed (6 Dec board) | to be filled |
| 6. Restore of the dev database tested           | Not met: [drill](restore-drill.md) written, not run             | not yet available      | to be filled |

Open owner decision: whether Calibrate and decision-email send are exit criteria (#148 comment, 6 Dec 2026).

## 1. One role, from Add a job to a recorded hire

**Criterion.** One role taken from Add a job to a recorded hire on Azure dev, by a recruiter and a hiring owner from a pilot team, using synthetic or consented data, with every step done in Credalent.

**Status.** Not met. The pilot team has not run a role. Nothing here counts as the team's run.

**Basis.** Observed, solo run only (below). Pilot team run: not yet available.

**Evidence.** to be filled (the team's run: job, hire record, date; no candidate values).

### The 6 Dec 2026 solo run (observed, not the pilot team's run)

On 6 Dec 2026 one tester, signed in as a test recruiter, ran the whole recruiter flow on Azure dev (build `9c377511`) in one workspace: a synthetic job, 20 synthetic CVs, ranking, evidence request, interview and decision, ending closed with one hire recorded. One person played every role, so this shows the flow can be driven to the end; it does not show a recruiter and a hiring owner doing it. It found five blockers. Their tickets are in the table below.

| #   | Blocker found                                                                                               | Ticket                                                      | Status                               |
| --- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------ |
| 1   | A candidate who answered an evidence request dropped from rank 1 to rank 20 (a contradiction hid the claim) | #1006 (PRs #1045, #1064)                                    | fixed on main; not yet re-run on dev |
| 2   | The profile had no section for the evidence a candidate sent back                                           | #1007 (PR #1052)                                            | fixed on main; not yet re-run on dev |
| 3   | Every CV-only candidate scored 0 with no next step shown                                                    | #1008, #1009 (PRs #1028, #1038)                             | fixed on main; not yet re-run on dev |
| 4   | Calibrate was a dead end                                                                                    | #1010 (PR #1033); the Calibrate page itself is #513         | fixed on main; not yet re-run on dev |
| 5   | The hiring owner could not act as an interviewer, and a hiring owner could not be invited from Add a job    | #1011, #1014, #1015, #1046 (PRs #1040, #1041, #1042, #1049) | fixed on main; not yet re-run on dev |

All five are ticketed under epic #1005 and fixed by merged PRs. Dev has run `d0fb808d`, which includes the fixes, since 6 Dec; a fresh recruiter run on dev has **not yet** been made, so whether each fix holds there is **not yet available**.

## 2. Journeys J0 to J4 against Azure dev

**Criterion.** J0, J1, J2, J3 and J4 run against Azure dev with no serious or critical axe violation ([journeys](../01-design/journeys.md)).

**Status.** Not met. J3 and J4 journey specs are merged (#147) and run in CI; no run against the Azure dev environment is recorded.

**Basis.** CI results are observed in CI only. Against dev: not yet available.

**Evidence.** to be filled (link to the recorded run against dev, with its date and build).

## 3. North Star: interviews per completed hire

**Criterion.** "Interviews per completed hire" shows an Observed value beside the team's baseline and the pass line. The pass line is 70% of the baseline, that is, 30% fewer interviews per hire ([PRODUCT.md](../../PRODUCT.md); the pass line is a workspace setting, AIV-P1-051).

**Status.** Not met. No hire has completed in a pilot workspace, so the metric reads "not yet available" by design; the team has not entered a baseline.

| Figure                                    | Value             | Basis                                |
| ----------------------------------------- | ----------------- | ------------------------------------ |
| Team's baseline, interviews per hire      | not yet available | baseline (to be entered by the team) |
| Interviews per completed hire, pilot role | not yet available | observed                             |
| Pass line (70% of baseline)               | not yet available | projection from the baseline         |
| Hires completed in the pilot              | not yet available | observed                             |

The 6 Dec solo run recorded one hire. It is not used here: it was one person, with no team baseline.

**Evidence.** to be filled (workspace dashboard on the date read, without candidate values).

## 4. Audit trail complete for every decision

**Criterion.** Export the audit trail for the pilot role: every rubric approval, score change, decision and hire names a person, a time and a reason, and no candidate was rejected without a person's decision (AGENTS.md 1.5, 3.6). System assessments (the worker's and the rescore jobs' score changes) are checked as described below.

**Status.** Not met: the check has not been run on the pilot role's dev data. In CI, `tests/integration/src/audit-trail-pilot.test.ts` drives a role through the real contracts, reads its trail as the job's CSV export does (AIV-P2-133) and asserts that each rubric approval, decision and hire names a person, a time and a reason, that each score change is either that or a system assessment (below), and that the only move to "not advanced" traces to a person's decision. Score changes made by the system (the worker and the owner-run rescore jobs) are checked as a separate kind: each reads "System assessment" in the export, with a cause and a reason, and never a person's id (AIV-P2-134); every other action must name a person. Rubric approvals now require a reason in the jobs module and the database (#1070, migration 0056), but approvals stored before 0056 may have no note: the database never checked them, and the append-only log is not backfilled.

**How to check.** As an admin or recruiter, open the pilot role's job and choose "Export audit trail (CSV)" in its header. In the file, for scoring guide approvals, decisions and hires, count the rows whose Actor type is not `user`, and those whose Reason starts with "No reason recorded". Expect zero; an approval older than migration 0056 may legitimately read "No reason recorded (approved before a reason was required)", so count those apart. For "Score changed", every row must read Kind "Person decision" or "System assessment" with a reason; count the system assessments separately, and expect each to name a cause in Change ("New evidence", "Contradiction check", "Scoring guide approved" or a rescore job's own sentence). A system row with no cause (it reads as the score alone) is allowed only when it was stored before AIV-P1-172 was deployed (merged 29 Nov 2026): count those apart; one stored later is a failure. A first assessment stored after a scoring guide approval may read "New evidence" with mapping on. The file names candidates: keep it out of the repository and of issues, and record counts only.

| Figure                                                        | Value             | Basis    |
| ------------------------------------------------------------- | ----------------- | -------- |
| Decision, approval, score-change and hire entries             | not yet available | observed |
| Of those, system assessments (score changes)                  | not yet available | observed |
| Of those, without a named person, system assessments left out | not yet available | observed |
| Of those, without a reason                                    | not yet available | observed |
| Candidates rejected without a person's decision               | not yet available | observed |

**Evidence.** to be filled.

## 5. No open MUST bug

**Criterion.** The board shows no open issue labelled `bug` and `priority: MUST`.

**Status.** On 6 Dec 2026 no such issue was left on the board (#1065 closed after its live eval passed on `main`). The five blockers above are fixed and closed. Re-read the board at the gate; any issue labelled bug and MUST reopens this criterion.

**Basis.** Observed on 6 Dec 2026; re-check on the gate date: not yet available.

**Evidence.** to be filled (saved board filter or `gh issue list` count on the gate date).

## 6. Restore of the dev database tested

**Criterion.** A restore drill of the dev PostgreSQL server, recorded in the runbook.

**Status.** Not met. The procedure is written in [restore drill](restore-drill.md): a point-in-time restore into a new server in `rg-credalent-nonprod`, UAE North, checks of table sizes, forced row-level security and the latest audit row, and clean-up. The owner runs it. Backups are in region with retention 7 days (set in `infra/dev.bicepparam`); that a restore works has not been shown.

**Basis.** Configuration read from the repository; drill result not yet available.

**Evidence.** The filled row in the record table of [restore drill](restore-drill.md): to be filled.

## Notes

- **Not claimed.** Nothing in this report is a verified pilot result until its evidence link is filled and its basis reads observed.
- **Update rule.** Change a status only with its evidence link in the same edit; leave a row at "not yet available" rather than write a figure that was not measured.
