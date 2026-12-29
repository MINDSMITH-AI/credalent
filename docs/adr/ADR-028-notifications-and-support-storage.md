# ADR-028: How notifications and support requests are stored, who reads them and what they never hold

- **Status:** Accepted, 26 Dec 2026. Decider: the owner, who ordered epic AIV-P2-E11 built on the defaults written in it; each default below can still be changed by him.
- **Ticket:** AIV-P2-178 (#1928), epic AIV-P2-E11 (#1926)
- **Amends:** [ADR-012](ADR-012-operator-console.md) points 6 and 7, for exactly the asker's name, the request's text and its messages

## Context

Notifications and support store new data for three kinds of owner: a workspace member, a candidate account and the platform. Support also lets the operator team read text a customer wrote. ADR-012 lets operators read platform metadata only, every workspace table is behind `FORCE ROW LEVEL SECURITY` ([ADR-005](ADR-005-workspace-tenancy.md)), and [AGENTS.md](../../AGENTS.md) 1.2 keeps personal data out of URLs, logs and subjects.

## Decision

1. **Three kinds of notification.**

   | Kind         | Where it shows                           | In quiet time                  |
   | ------------ | ---------------------------------------- | ------------------------------ |
   | Good to know | Bell only                                | Waits                          |
   | Needs you    | Bell, then email if not seen             | Waits; the email goes at 09:00 |
   | Act now      | Bell, banner and email (phone if chosen) | Comes through                  |

   The number on the bell counts open "Needs you" and "Act now" rows only. A notification never changes a stage, a score or a decision (AGENTS.md 1.5).

2. **Every row has one owner and one isolation key.** All tables with a key have `FORCE ROW LEVEL SECURITY`.

   | Row                                                                         | Key                                                   | Who reads it                                                              |
   | --------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------- |
   | A member's notification and their choices                                   | `app.workspace_id` (`tenantPolicy`)                   | That member only, and only while they still have the job's grant          |
   | A member's support request and messages                                     | `app.workspace_id` (`tenantPolicy`)                   | The asker, the workspace's admins, and operators through point 3          |
   | A candidate's notification and question                                     | `app.candidate_account_id` (`candidateAccountPolicy`) | That candidate; an operator reads the question's text, never who asked it |
   | An operator's broadcast, a known problem, a saved answer, an automatic rule | Platform, no personal data (`GLOBAL_TABLES`)          | Operators; its public words reach the people it is for                    |
   | The support index                                                           | Platform, opaque ids only (`GLOBAL_TABLES`)           | Operators, to build the one list                                          |

3. **Operators read support without a bypass.** `support.request_index` holds the request id, its workspace id or candidate account id, status, whether it waits for the asker, the due time and the assigned operator's id, and nothing anyone typed. It is written in the same transaction as the request. The one list orders the index, then reads each shown request inside `withWorkspace(<its workspace>)` (or its account's scope) under the unchanged policies, 10 a page. The list's "Solved" filter shows the fixed and closed ones the same way. The console's search (AIV-P2-239), for a role that answers support, reads every owner's scope that the index names, one transaction moved from scope to scope under the same policies, and matches the request's number or title; it keeps the term nowhere. There is no role with `BYPASSRLS` and no new database role. The console gets the asker's name, the request's text and its messages, through the `support` contract only. Candidate names, contact details, CVs, scores, evidence and the rest of ADR-012 point 7 stay unreadable to operators. A candidate's question shows as "Candidate, ending …551".
4. **Assigning.** Any operator whose role answers support ([ADR-029](ADR-029-team-model.md) point 6) can take a request or pass it to any other who does; the list of people shows how many open requests each one has, so the free person is easy to see. A take succeeds only while nobody has the request. Both are audited. The asker sees the first name and last initial of who helps, never their email.
5. **Names and text.** A notification stores ids and a count; its words are built when it is read, so an erased person's name is gone at once. Support text can hold a name somebody typed: the form asks people not to, and the asker or a workspace admin can remove a message's text, which then reads "Removed". Context sent with a request is an allow-list: page route (ids and query string left out), browser, time, error reference and job id. Team notes are never returned to a workspace member. A workspace admin may do on a request what its asker may: reply, close it, answer "Is it solved?" and rate it, as well as read it and remove text. An operator reading a request's text and messages is audited in both logs ([ADR-012](ADR-012-operator-console.md) point 8); the list shows the title only. Audit entries about support hold ids only.
6. **Nothing private leaves.** No URL, log, telemetry field or email subject carries a name, a message, a request title or a request number. No email or phone message carries a score, a CV or a candidate's name. The one title that is a subject is that of an operator's hand-written message (AIV-P2-190): operator text about the product, never a message a person sent or anything about a person.
7. **How long we keep it, and erasure.**

   | Kind                                 | Kept                             | What erasing a candidate (for example Sara Al Qahtani) removes                |
   | ------------------------------------ | -------------------------------- | ----------------------------------------------------------------------------- |
   | A member's notification              | 90 days after its last change    | Every row holding the candidate's id                                          |
   | A member's support request, messages | 24 months after it is closed     | Nothing by id: none is stored. Typed text is removed by the asker or an admin |
   | A candidate's notification, question | 90 days; 24 months after closing | All of it, with the account                                                   |
   | Broadcasts, problems, saved answers  | Kept: no personal data           | Nothing: they hold none                                                       |

   A support request left at "fixed" with no answer for 14 days is closed by the daily job, as the system and audited, so its text is not kept for ever; the 24 months run from that close. This is our default. A note or an assignment does not restart the 14 days.

8. **Candidates get service news only**, and each message follows an action by a person. News needs an agreement to news, which does not exist yet, so news cannot target them. Email opens are never tracked; only what is seen or pressed inside the app is counted.
9. **Modules.** `modules/notifications` gets the in-app rows, choices and broadcasts. `modules/support` is new: requests, messages, the index, known problems and saved answers.
10. **The support clock** runs Monday to Friday, 09:00 to 18:00 Gulf time (`Asia/Dubai`), and measures time to the first answer: "No, I am stuck" 1 hour, "Yes, but it is slow" 4 hours, "Yes, no hurry" one support day (9 hours). shortcut: public holidays count as working days, add a calendar when customers complain.
11. **Operators have a bell of their own (AIV-P2-230, #2043).** It stores no notification: "Needs you" and "Good to know" are read from their sources each time, so an item goes for everyone when one person handles it. One pure rule in `modules/ops` (`domain/bell.ts`) says which role is told what, from the permission map of [ADR-029](ADR-029-team-model.md) point 6; a kind the role is not told of is not read, and a person is never told of their own request or action. A row shows only the company's name, a request's number (`CR-…`), "Candidate, ending …551", a count and an age: never a title, a message, a reason, a listing's words, a skill's name, a person's name or email, or anything about a candidate. A source that cannot be read is named; it never reads as nothing, and that opening does not count as a visit. `ops.operator_bell` holds, per operator, when they last opened it and their email switch. **Opening the bell is not audited:** it changes only the operator's own "last opened" time and shows what its pages show. Changing the switch is audited (`operator.changed`, by the operator's row id).
12. **Emails to operators (AIV-P2-231, #2044)** follow the same rule from the worker. At once: a workspace to approve, a request for a second person, and a support request within 60 support minutes of its due time or past it, when it has waited 30 minutes and the operator has not opened the bell since; once per item and operator, ever. A summary at 09:00 Gulf time, Monday to Friday: the other open work and the news since the bell was last opened, none when there is nothing. They hold counts and one link to `/ops`, and are queued in the reserved Credalent tenant like the other operator mail; `message_operator_bell_key` makes "once" hold in the database. Nobody paused, removed, past their last day or who turned them off is emailed. The 30 minutes, the 60 minutes, 09:00 and the days are defaults the owner can change. shortcut: an item older than 7 days is not emailed by itself, so turning the emails on is not a flood; the summary counts what still waits in support, listings and skills.

## Consequences

- An operator can read a name a customer typed into a request. The form's notice, the remove action and the 24 months limit it; the database does not.
- The console's list costs one transaction per shown row, bounded by the page size.
- Support access to a workspace is decided apart (#1361). Phone messages (#1945) need their own ADR because push leaves the region, and email replies (#1946) wait for [ADR-026](ADR-026-receiving-application-email.md).
