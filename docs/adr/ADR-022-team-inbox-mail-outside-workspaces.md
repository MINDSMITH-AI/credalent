# ADR-022: Credalent's own team-inbox mail, sent outside any workspace

- **Status:** Accepted, 10 Dec 2026, by the builder of AIV-P5-014 under the owner's rule to decide open product points as a pilot recruiter would and record why; the owner may reopen it on #269.
- **Ticket:** AIV-P5-014 (#269), epic AIV-P5-E01 (#32). Later: AIV-P5-016 (#297) stores these requests for operators.
- **Amends:** nothing. It uses [ADR-005](ADR-005-workspace-tenancy.md) point 4's rule for platform work ("a fixed synthetic workspace id instead of an exception to the policy").

## Context

The website's "Tell us the role you need" sends one email to Credalent's team inbox. Every email goes through `@credalent/notifications` (AIV-P0-017), whose `queueEmail` runs in the caller's workspace transaction and names the human-confirmed action that caused it. A website visitor has no workspace and no account. `notifications.message` and `notifications.outbox` carry `workspace_id` under the tenant policy with `FORCE ROW LEVEL SECURITY` ([ADR-005](ADR-005-workspace-tenancy.md)), and AGENTS.md 1.4 forbids weakening either layer. The ticket also asks for a per-address limit of five requests an hour, enforced on the server.

Options considered:

1. **A nullable `workspace_id` and a policy for null rows.** Changes the tenant policy of every email table; a missed check would expose team mail to every workspace or the reverse. Refused (AGENTS.md 1.4).
2. **A second table for team mail**, with its own outbox, relay route and send handler. The same sending path twice, for one email. More code, nothing safer.
3. **A reserved tenant for Credalent's own mail.** The rows stay in `notifications.message` under the unchanged tenant policy, in a tenant no workspace can be.

## Decision

1. **Team-inbox mail lives in a reserved tenant: the nil UUID** (`00000000-0000-0000-0000-000000000000`, `CREDALENT_TENANT` in the module's composition). Workspace ids are UUIDv7, so no workspace has it, and no request context can set it: `app.workspace_id` comes from a checked membership or a signed token. The tenant policy is untouched, so no workspace reads this mail and this path reads no workspace's. The relay and the send handler need nothing new: the envelope carries the reserved id, and the consumer opens it as it opens any workspace.
2. **One composition method, not a contract method:** `queueTeamEmail(db, { to, data })` opens its own transaction in that tenant (module code never holds the pool, so it is not on `NotificationsContract`). It reuses `queueEmail` whole: the same validation, rendering, sealing, `EmailQueued.v1` and send handler. Only the `role-family-request` template exists; it is one of Credalent's own emails, so no workspace branding is read.
3. **The cause is the visitor's own send** (a new UUIDv7 per request), as the application receipt's is the candidate's own "Send application". Nothing is sent to a candidate or a workspace, so AGENTS.md 1.5 is not touched.
4. **The limit is PostgreSQL's.** `notifications.message.sender_hash` (nullable, null on every other email) holds the HMAC of the visitor's address, the same keyed hash as `recipient_hash`, so the address is never stored or logged in the clear. In the transaction, a per-hash `pg_advisory_xact_lock` serialises one address's sends, then the rows of that hash in the last hour are counted (`message_sender_idx`); at five, nothing is queued and the caller gets `limited`. Replies go to the visitor (`replyTo`); the address, name and words are sealed on the row like any email.
5. **The web app shows the button only where the email can be sent:** `OUTBOUND=on` and `TEAM_INBOX` set. In the pilot (`OUTBOUND=off`) the website has no button.

## Consequences

- No RLS policy, role or grant changed; the tenancy suite needs no new exception. `tests/integration/src/role-family-request.test.ts` proves a workspace reads none of this mail with only RLS in the way, the sixth request in an hour is refused (also under concurrency), a filled honeypot queues nothing, and no log line carries the visitor's name, address or note.
- `TEAM_INBOX` is a new web setting, not yet in `infra/modules/web.bicep` (a `shortcut:` in `env.ts`). Until the owner names the team inbox and it is added there, the button stays hidden on Azure environments.
- A team-inbox row keeps the visitor's sealed name, address and note with no retention or deletion path: no workspace or candidate request reaches the reserved tenant (a `shortcut:` in `schema.ts`). AIV-P5-016 (#297), which stores these requests for operators, must add both.
- The per-address limit does not stop a bot that changes its address each time. shortcut: add a per-network limit at the edge with Front Door's WAF rate limit (AIV-P5-E03, #34).
- Another kind of Credalent-own team mail reuses the reserved tenant and `sender_hash`, with its own template.
