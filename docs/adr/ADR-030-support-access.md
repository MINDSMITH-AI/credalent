# ADR-030: Support access to a workspace: asked, approved by the workspace admin, read-only, setup only, 24 hours

- **Status:** Accepted, 11 Dec 2026. Decider: the owner, who chose option 2 on [#1361](https://github.com/MINDSMITH-AI/credalent/issues/1361). Whether scoring guide content is readable (point 3) was left to this record: it says no, our default, which the owner can change.
- **Ticket:** AIV-P5-035 (#1361); built by AIV-P5-060 (#1369) and AIV-P5-083 (#1980) for the read-only view
- **Amends:** [ADR-012](ADR-012-operator-console.md) point 3, by one time-limited, approved, read-only view of a workspace's setup. Point 7 stays whole.

## Context

The console draws a "Support access" panel. ADR-012 gave an operator no membership, no recruiter page and no "sign in as" (point 3) and listed what an operator can never see (point 7). Most support cases (a job stuck, an email not sent, a scoring guide not approved) are questions about a workspace's setup.

The owner, 11 Dec 2026: "**option 2.** With the workspace admin's approval, an operator gets read-only access to the workspace's setup only, for at most 24 hours (jobs and their status, settings, members and roles, email and integration state, error ids). No candidate record, score, file or note is readable." "Whether rubric content is included is for the ADR to say."

## Options

| #   | Option                                                               | Taken    | Why                                                                                                                                                   |
| --- | -------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | No support access                                                    | Rejected | Support would work from counts and a screen share the customer runs, which is slow for setup faults that carry no candidate data                      |
| 2   | Admin-approved, read-only access to the workspace's setup only       | Taken    | Solves most cases while no operator reads candidate data, so AGENTS.md 1.2 and 1.9 and ADR-012 point 7 hold as written                                |
| 3   | The same plus the recruiter app without raw files or contact details | Rejected | Amends point 7, makes Credalent staff process candidate data and needs a clause in the customer agreement; only in a later record, after legal review |
| 4   | Read-only "sign in as" the admin                                     | Rejected | Impersonation: it reads raw files and contact details and records the admin as the actor                                                              |

## Decision

1. **Who asks.** An operator whose role may "Ask to look inside a workspace" ([ADR-029](ADR-029-team-model.md) point 6: Owner and Support), under `platformOperator('workspace.look_inside')`, with a required reason of up to 500 characters that the workspace admin sees. It starts from the workspace's console page or from a support request. One request or grant per workspace is open at a time; the operator who asked, and only they, can take it back, while it waits or while it is allowed.
2. **Who approves.** A workspace admin with a second factor proven at most 12 hours ago (ADR-012 point 10) approves or refuses, after a preview. Never an operator, neither the one who asked nor any other, also when they are an admin of that workspace. An unanswered request lapses after 24 hours.
3. **What an operator can read** during a grant, through named read-only contract methods, one per row. Nothing else.

   | Readable                                                                                                                                                                     | Contract (AIV-P5-083)                 |
   | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
   | Workspace settings, hiring defaults, rounds and branding                                                                                                                     | `workspaces`: settings and branding   |
   | Members: name, email, role, status, job grants; open invitations                                                                                                             | `workspaces`: members and invitations |
   | Jobs: title, description, stage, client, hiring owner, publication                                                                                                           | `jobs`: a setup list                  |
   | Scoring guide versions: number, status, who approved, when. **Not their content**                                                                                            | `jobs`: approval state                |
   | Integration state (ChatGPT and Claude, Teams, API keys: on or off, names and dates, never a key or token)                                                                    | `workspaces`, `interviews`            |
   | Email delivery: template, status, time, message id. Never a recipient, subject or body. An email that says anything about a candidate reads as one neutral "candidate email" | `notifications`: a delivery list      |
   | Error reference ids and the job or route they happened on                                                                                                                    | the support request's context         |

   **Never readable**, each with why: candidate names and contact details, CVs, documents, evidence, scores, rankings, interview notes and decisions are candidate data (ADR-012 point 7, AGENTS.md 1.2); raw files and contact details never leave the hiring team (AGENTS.md 1.9); scoring guide content is on point 7's list, and keeping it unreadable keeps that point whole. A job's title and description are the text the workspace writes to publish to candidates and hold no candidate data; a draft's are readable too, since a draft is where a setup gets stuck. An email's template name and time would tell a stage, an answer or a decision, so only the templates about the workspace, its members and its jobs are named; every other one, and any new one, reads "candidate email", and held rows are left out. A screen that mixes both (a job's page with its applications) is not shown; only the setup fields are.

4. **How long.** 24 hours from approval by the injected clock. It ends by itself: every check compares the end time, so no job has to run for access to stop. The admin can end it at any time, except while the workspace is suspended. While the workspace is suspended a grant reads nothing, as its own members read nothing (owner, 17 Dec 2026, AIV-P2-037); the 24 hours keep running.
5. **Read-only.** Every write by an operator during support access is refused on the server, not hidden in the interface (AGENTS.md 1.3): the console gets no member context, so no `workspaceAction` can run for an operator, and the read contracts have no write. No "sign in as", no impersonation, no membership.
6. **Tenancy.** Every read runs inside `withWorkspace(<that workspace>)` as the normal app role, under the unchanged tenant policies and `FORCE ROW LEVEL SECURITY` ([ADR-005](ADR-005-workspace-tenancy.md)). No role with `BYPASSRLS`, no new database role. A jobs read sets the job scope to `all` for its own transaction, as the console's job count does (ADR-012 point 6), and returns setup fields only. The one read path, `readUnderGrant`, checks on the server, in the read's own transaction, that the workspace is active, that its grant is approved and not past its end and that it is **the asking operator's own**: an operator never reads on a colleague's grant. The read holds the grant's row (`FOR SHARE`) until it commits, so an admin's "End access now" waits for a read in flight and none starts after it. `platformOperator('workspace.look_inside')` reads that operator's current role in the same request. Each module's read names its fields, and a test holds the exact list.
7. **Audit.** The request, its approval, refusal, withdrawal or lapse, every page or record read during access, and the end (by the admin or by the clock) are written to `audit.platform_entry` and the workspace's `audit.entry`: actor `operator:<user id>` for what an operator does, the admin for their answer, the system in the workspace's log for the clock (the platform log names the operator who asked). The reason is the note. Audit values hold ids only.
8. **What the workspace sees.** While access is allowed, every member sees a banner with the end time in the workspace's time zone, and admins can manage it from there. A request tells the admins with a "Needs you" notification and an email holding the workspace name, the reason and a link, never candidate data; the reason is never in a URL, log, telemetry or subject (AGENTS.md 1.2). The form tells the operator not to name a customer's candidate in the reason.
9. **Pilot.** While `PILOT_MODE` is on it works the same. The pilot sends no email (`OUTBOUND` off), so the admin learns of a request from the notification.
10. **AGENTS.md 1.9** is unchanged: it limits what people outside the hiring team see of candidates, and an operator sees no candidate at all.

## Consequences

- ADR-012 point 3 now allows one time-limited read that the customer approves. Points 1 to 2 and 4 to 10 are unchanged.
- The setup view is a list of contracts to keep narrow: a field added to one of them is a field support can read.
- An operator who is also a workspace's admin cannot approve access to it; another admin of that workspace must.
- A reason that names a candidate cannot be erased: it is the note of platform and workspace audit entries, and a person's erasure removes only notes filed about them. Accepted; the form asks the operator not to name a candidate.
- A workspace export from the console (AIV-P5-058, #1368) is not decided here.
