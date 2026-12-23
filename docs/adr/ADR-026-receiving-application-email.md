# ADR-026: Application email arrives in a Microsoft 365 mailbox Credalent owns

- **Status:** Proposed, 23 Dec 2026. The owner chose the option on #1825 (23 Dec 2026). It is not Accepted until the owner approves the named exception in "Data residency" below and confirms the tenant's data location; the same change then adds the exception to [AGENTS.md](../../AGENTS.md) 1.10.
- **Ticket:** AIV-P2-169 (#1825), epic AIV-P2-E10 (#1821). Unblocks AIV-P2-057 (#411) once Accepted.
- **Builds no code, resource or DNS change.** Those are #411 and the owner.

## Context

Customers' CVs often reach them as email. Nothing in Credalent receives mail: Azure Communication Services sends only, `api/webhooks/acs-email` takes outbound delivery reports, and ADR-001 names Microsoft Graph for sending only. A received message holds a candidate's CV, name, address and text, so where it is received, stored, backed up, logged and kept is bound by AGENTS.md 1.2 and 1.10.

## Options

| Point                       | A. Microsoft 365 (Exchange Online) mailbox we own, read through Graph                                                                                                                                                  | B. A mail provider with an inbound webhook (Mailgun, SendGrid Inbound Parse)                                                                                                                                         |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Received and stored at rest | In the tenant's Microsoft 365 geography. For a UAE tenant: mailbox content stays at rest in the UAE ([Exchange Online data residency][exo-residency]), in Abu Dhabi and Dubai ([datacentre locations][m365-locations]) | Outside the UAE. Mailgun offers US and EU regions only ([Mailgun regions][mailgun]); SendGrid's data residency is EU only and is documented for sending, not for Inbound Parse ([SendGrid data residency][sendgrid]) |
| Queued and in processing    | Exchange Online Protection scans it on the way in; Microsoft commits to data at rest, and documents nothing yet about where mail is processed ([data residency][m365-residency])                                       | In the provider's region                                                                                                                                                                                             |
| Backed up and retained      | A deleted message stays in Recoverable Items (14 days by default) inside the same tenant, then is purged ([limits][exo-limits])                                                                                        | The provider's own retention; not confirmed                                                                                                                                                                          |
| Logged                      | Message trace holds sender, recipient and subject. Where it is kept and for how long is not confirmed here                                                                                                             | The provider's event logs, in its region                                                                                                                                                                             |
| Subprocessors               | Microsoft, already ours for Azure and Entra                                                                                                                                                                            | A new one, holding candidates' CVs                                                                                                                                                                                   |
| Exception to 1.10           | One, narrow (below)                                                                                                                                                                                                    | A full one: the message leaves the country                                                                                                                                                                           |
| Cost                        | A licence for the mailbox (a shared mailbox up to 50 GB needs none, but the app and admin setup need a paid tenant plan)                                                                                               | A monthly plan                                                                                                                                                                                                       |

## Decision

Option A. B is rejected: candidates' mail would leave the UAE.

1. **One mailbox, one address per job** by plus addressing, which Exchange Online has on by default ([plus addressing][plus]): `jobs+<token>@<inbound domain>`. `<token>` is at least 16 random characters (80 bits or more) from an unambiguous lower-case alphabet, stored in a workspace-owned table with row-level security. It carries no job name, number or workspace. A recruiter can reissue it (preview, confirm, audited); mail to an old token is treated as unknown. The `jobs+<slug>@` form in #411's description is guessable and is replaced.
2. **Reading.** The worker reads new messages through Microsoft Graph with an app-only identity whose access is limited to this one mailbox (Exchange RBAC for Applications, or an application access policy). `Mail.ReadWrite` without that limit would reach every mailbox in the tenant.
3. **Notifications, not signatures.** Graph does not sign the raw body, so AGENTS.md 3.11's signature check is replaced for this route by: a subscription `clientState` secret from Key Vault, compared in constant time before anything else is read; the validation-token handshake; and the notification treated as a hint only. It carries no content we trust: the message is fetched from Graph with our own identity ([webhooks][graph-webhooks]). The route answers within 3 seconds and only queues the opaque message id. Because notifications can be dropped, a scheduled sweep of the mailbox picks up anything missed; a subscription is renewed before it expires.
4. **Idempotency** on the message's immutable id plus the attachment id: one channel arrival per attachment (the key of AIV-P2-167), so a redelivery or a sweep files nothing twice.
5. **Filing.** Each attachment goes through the files module (quarantine, malware scan, then Blob in UAE North) and intake's channel arrival: the standing confirmation, the Needs review list for what is not a usable CV (AIV-P2-168) and the daily cap of 100 per job (AIV-P2-170) apply. The sender's address and the message text are kept in the database only, never in logs, telemetry, queue messages or URLs.
6. **Deleted after filing.** Once every attachment is filed or listed, the worker permanently deletes the message, so the mailbox is not a second store of personal data. Recoverable Items then holds it for the tenant's retention (14 days by default, and not to be raised). A message the worker cannot process stays at most 30 days, then is deleted.
7. **Size, spam, malware.** Exchange Online accepts up to 36 MB a message by default ([limits][exo-limits]); each attachment is held to the CV limit of 10 MB. Exchange Online Protection filters spam and malware first; quarantined mail is not read. Our own malware scan still runs on every file.
8. **Unknown or old address.** Nothing is filed or stored: the message is deleted, and a platform row keeps the message id, time and reason only, never the sender, subject or body.
9. **Erasure.** A person's erasure removes their arrival, files and the stored sender and text with their records. Mail already purged from the mailbox needs nothing more; Recoverable Items empties on its own.
10. **Testing without real mail.** The Graph client sits behind a port. Unit, integration and CI runs use a fake that serves synthetic messages (`@example.com`); nothing in CI reaches Microsoft 365.

## Data residency

The message is kept **in the UAE**, but Microsoft 365 does not let us pin it to **UAE North**: a UAE tenant's data at rest may be in Dubai or Abu Dhabi, and Microsoft replicates between them. AGENTS.md 1.10 says UAE North and no cross-region replication without an ADR, so this decision needs a named exception, to be approved by the owner and added to 1.10 in the same change that marks this ADR Accepted:

> Exception: application email is received in Credalent's own Exchange Online mailbox in a UAE-located Microsoft 365 tenant, where Microsoft may keep it in Dubai or Abu Dhabi until it is filed and deleted (ADR-026). Attachments are copied to Blob in UAE North.

## Owner steps

1. Confirm the tenant's data location (Admin centre, Settings, Org settings, Organization profile, Data location) reads United Arab Emirates, and approve the exception above.
2. Create the mailbox and, if the domain is new, verify it in the tenant and set its MX record in DNS (with SPF and DMARC as Microsoft gives them).
3. Register the Entra app, grant the mail permission with admin consent, and limit it to that mailbox.
4. Put the client credential (or set up a federated credential) and the `clientState` secret in Key Vault.
5. Apply the infrastructure change that gives the worker the settings and the web app the public route.

## Consequences

- #411 builds against this: the address format, the notification check and the sweep. It is updated when this ADR is Accepted.
- The route has no body signature; its safety rests on fetching from Graph, never on the notification's content.
- A subscription that lapses stops notifications; the sweep bounds the delay.
- Cost is a tenant licence rather than per-message pricing.
- Reading a recruiter's own Outlook folder is a separate decision (AIV-P2-173).

[exo-residency]: https://learn.microsoft.com/en-us/microsoft-365/data-residency/m365-dr-service-exo
[m365-residency]: https://learn.microsoft.com/en-us/microsoft-365/data-residency/m365-dr-what-is-data-residency
[m365-locations]: https://learn.microsoft.com/en-us/microsoft-365/data-residency/m365-dr-datacenter-locations
[exo-limits]: https://learn.microsoft.com/en-us/office365/servicedescriptions/exchange-online-service-description/exchange-online-limits
[plus]: https://learn.microsoft.com/en-us/exchange/recipients-in-exchange-online/plus-addressing-in-exchange-online
[graph-webhooks]: https://learn.microsoft.com/en-us/graph/change-notifications-delivery-webhooks
[mailgun]: https://www.mailgun.com/regions
[sendgrid]: https://www.twilio.com/docs/sendgrid/data-residency
