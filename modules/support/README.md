# @credalent/support

Support requests and their conversation (AIV-P2-184, [ADR-028](../../docs/adr/ADR-028-notifications-and-support-storage.md)). Apps build it from `@credalent/support/composition`; other code imports the contracts only.

- **Member (`createSupport(workspaces, audit, now)`):** create (once per request key), list (own; an admin also the workspace's; 10 a page), get (never a team note), reply, remove a message's or the request's own text, answer "Is it solved?", close, rate. Every role may ask, also while the workspace is paused (`support.request`). Only the asker and admins read a request; anyone else gets `not_found`.
- **Operator team (`createSupportConsole(db, audit, { isActiveMember, onTeamReply, now })`):** the one list (least support time left first), open counts, take, assign, write for a customer, reply, note, mark solved, today's figures, a workspace's facts and the saved answers. It checks no role: call it only behind `platformOperator()`, and check that an assignee is an operator. `onTeamReply(tx, reply)` runs in the reply's transaction, for the asker's notification.
- **Clock:** Monday to Friday 09:00 to 18:00 Gulf time; first answer due after 1 h, 4 h or 9 h of it (`domain/clock.ts`).
- **Tables:** `support.request` and `support.message` (tenant policy, `FORCE ROW LEVEL SECURITY`), and `support.request_index`, a platform table with opaque ids, enums, a reply count and times only, written in the same transaction as every change. `support.saved_answer` is a platform table of the team's own titles and texts, no personal data; saving and removing one is in the platform log. The console orders the index, then reads each request inside `withWorkspace(<its workspace>)`; there is no bypass. Numbers (`CR-1000` up) come from a sequence.
- **Audit:** ids and enums only, never a title or a message; a member's action in the workspace's log, an operator's in both (ADR-012 point 8), reading a request's text included. The list returns titles, not text.
- **Retention:** `createSupportPurge` (the worker, daily) closes a request left "fixed" for 14 days and deletes requests closed for 24 months; one that fails is counted and tried again the next day.
- **Erasure:** `personErasure` is registered and deletes nothing: no candidate id is stored (ADR-028 point 7). Typed text is removed by the asker or an admin.
- **Not here yet:** candidate questions (#1944), known problems (#1939).

shortcut: a demo-seed reset purges a synthetic workspace but not its support rows, which stay in the console's list; add `support` to the reset when support requests are seeded.

## A candidate's question (AIV-P2-194)

`candidate_request` and `candidate_message` mirror the member tables under the candidate account's policy. They share the number sequence, the console's list and its rules. The console sees "Candidate, ending …" and the text, never who asked. A candidate cannot write back, so the team's reply marks the question fixed. `onCandidateReply` queues the one email; the console's composition root passes `supportAnswerEmail` (apps/web).
