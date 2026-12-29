# ADR-034: Read applications from a folder of a recruiter's own Outlook

- **Status:** Proposed, 30 Dec 2026; accepted when the owner accepts it on #1829.
- **Ticket:** AIV-P2-173 (#1829), with AIV-P2-174 (#1830) and AIV-P2-175 (#1831), epic AIV-P2-E10 (#1821). Separate from [ADR-026](ADR-026-receiving-application-email.md), which is Credalent's own mailbox.

## Context

Many customers' CVs already sit in an Outlook folder. A recruiter can give Credalent read access to their own mailbox. That mailbox holds far more than applications, so what may be asked, read and kept has to be decided before anything is built (AGENTS.md 1.2, 1.10). [ADR-020](ADR-020-create-teams-meetings-with-delegated-graph.md) already connects Microsoft accounts for meetings.

## Decision

1. **Delegated, read only.** The scopes are `https://graph.microsoft.com/Mail.Read` and `offline_access`, nothing else: no application-wide mailbox access, no sending, no change to mail, no calendar, profile or directory. No name or address of the account is read or kept. Work and school accounts only (authority `organizations`).
2. **One app registration, shared with Teams** (ADR-020 point 2): `Mail.Read` is added to it, with a second redirect address, and the publisher is verified. Its consent is asked apart from the Teams one, when a recruiter connects Outlook. One registration means one consent record per member: a refresh token issued to this app for Teams can also obtain `Mail.Read` once the member has consented to both, so while Teams stays connected that ability outlives "Disconnect Outlook". Credalent asks the Teams token only for Teams scopes; a second registration would remove the ability, and the member or their admin ends it by revoking the app at Microsoft.
3. **A connection of its own, per member and workspace** (`intake.outlook_connections`, row-level security forced). OAuth 2.0 authorization code with PKCE and a signed state bound to the member, the workspace and the browser, good for ten minutes. Admins and recruiters only, each for their own mailbox; no one else can use or see it. It is a table apart from Teams': the module that owns intake owns it, and ending one connection must not end the other.
4. **Tokens:** only the refresh token is stored, sealed with AES-256-GCM under its own Key Vault key (`outlook-token-encryption-key`) by the vault Teams now shares (`packages/db`, `vault`). Access tokens live in memory for one use. No token, code, state, mail address or Microsoft answer goes in a log, span, address, error, queue message or audit value.
5. **It ends** when the member disconnects, leaves the workspace or changes to a role that adds no CVs (the row is deleted and audited), or when Microsoft refuses a refresh (the token is deleted and the row reads "Reconnect Outlook"). Revoking the app at Microsoft has the same effect at the next refresh.
6. **One folder per job, never more.** The recruiter picks it and sees how many emails in it have attachments before confirming; the standing right-to-process confirmation of AIV-P2-167 is recorded for the `outlook` channel. Folder names are read for the picker. Messages and attachments are only ever asked for **under the chosen folder's path**: no other folder, no subfolder, and never a message body, subject or sender (`$select` names the id and whether it has attachments).
7. **What is kept:** each attachment's file, name and size, as the channel arrival of AIV-P2-167 keeps it (scanned, filed as a held application or listed under "Needs review", capped at 100 a job a day), and an id made by hashing Microsoft's message and attachment ids. Sender and subject are not stored. Pictures placed inside the message (signature logos) are not attachments here.
8. **New mail** (AIV-P2-175): Graph change notifications, with a delta query every 15 minutes for what was missed or when a subscription lapsed. A subscription that lapsed and Microsoft refuses to make again does not stop that reading, and the job says "New mail is not being imported. Reconnect Outlook." with the last check; a busy or unreachable Microsoft says nothing. **Graph does not sign the body,** so AGENTS.md 3.11's signature check is replaced on this route by the subscription's `clientState`: an HMAC, under a key derived from the token key, of the workspace and job ids in the notification address, compared in constant time before anything is read. The validation handshake is answered. Nothing else in the payload is trusted or logged; a notification only queues a sync by opaque id, and the mail is fetched with the member's own connection. The route is public (`publicEntry`).
9. **A sync reads only when it still may:** the member still connected, still an admin or recruiter who works on the job, the workspace active, the job open and the folder's switch on. Turning the link off or disconnecting removes the subscription and stops reading. When only the member who linked it may no longer add to the job, the job says so.
10. **Testing without real mail.** Microsoft sits behind a port, and every test and CI run stubs it with synthetic messages (`@example.com`).

## Data residency

The attachments are copied to Blob and the database in UAE North (AGENTS.md 1.10). The mail itself stays in the customer's Microsoft 365 tenant, wherever that is hosted; Credalent moves nothing out of the country that was not already outside it. No mail or candidate data is sent to Microsoft.

## Consequences

- **The customer's Microsoft 365 admin may have to approve the app once;** the row says so.
- **`Mail.Read` lets an app read the whole mailbox.** Microsoft has no narrower delegated permission for one folder, so the limit is this code (point 6), tested, and said on the consent and Settings rows.
- **Cost:** reading mail is not among Microsoft's metered Graph APIs (projection; check the metered list before accepting).
- **Erasure:** a person's erasure removes their files. The mail stays in the recruiter's mailbox, which is the customer's, and the folder can be read again from the start (Microsoft forgets a cursor, or the job is linked anew). So an erased Outlook arrival is kept as a tombstone: the workspace, the job, the channel and the id made by hashing Microsoft's message and attachment ids, with the file, its hash, name, type, size and times cleared. Neither id is derived from anything about the person. A read that meets a tombstone files nothing. Ids are asked for as immutable, so a moved email keeps its id. A tombstone does not reach a second copy of the CV in another email, or the same folder linked to another job under a new confirmation.
- **Publisher verification** is needed before most tenants let their users consent.
- The plan gate (`intake.outlook`) is AIV-P2-177's (#1834).
