# ADR-020: Create Teams meetings through a recruiter's delegated Microsoft Graph connection

- **Status:** Proposed, 26 Dec 2026; accepted when the owner accepts it on #751.
- **Ticket:** AIV-P1-198 (#751), epic AIV-P1-E14 (#747). Builds on [ADR-019](ADR-019-interview-calls-in-the-customers-meeting-software.md). AIV-P2-100 (#755) adds its transcript permissions here.

## Context

The interview call runs in the customer's own meeting software and its link is pasted (ADR-019). A recruiter who uses Teams should not copy links by hand. Recruiters sign in to Credalent through Entra External ID with email and password or Google ([ADR-009](ADR-009-identity-and-account-model.md)), so the sign-in gives no access to their Teams.

Amended by the owner on 7 Dec 2026: Credalent creates a **calendar event with a Teams meeting**, not a standalone online meeting, because Microsoft gives the transcript of a meeting only when it is an event on the organiser's calendar ([Microsoft](https://learn.microsoft.com/en-us/graph/api/onlinemeeting-list-transcripts)).

## Decision

1. **A connection of its own, per member and workspace.** An admin or recruiter connects their work account on "Your account" (OAuth 2.0 authorization code with PKCE and a signed state bound to the member, the workspace and the browser, good for ten minutes and one use). Only that member's scheduling uses it.
2. **One multi-tenant app registration in a workforce tenant**, work and school accounts only (authority `organizations`). Credalent's only tenant today is the External ID tenant, which cannot host it. **Which workforce tenant is the owner's decision**, still open (`owner-decision`); [the runbook](../runbooks/microsoft-teams-app.md) says what to pick. Until its settings exist the feature is off and the link is pasted.
3. **Delegated permissions:** `Calendars.ReadWrite` (create the event), `offline_access` (create it later without signing in again), `openid` and `profile` (the tenant id and the account's object id, which AIV-P2-100 needs to name the organiser) and `User.Read`. The ticket listed only the first two; `User.Read` is added because the account page names the organisation, and Microsoft lists it as the least that reads `/organization`, giving "only the id, displayName, and verifiedDomains" ([Microsoft](https://learn.microsoft.com/en-us/graph/api/organization-list)). `OnlineMeetings.ReadWrite` is left out unless the live check shows transcription is off by default in these meetings.
4. **`Calendars.ReadWrite` would let an app read and change the person's whole calendar.** Credalent only creates its own events: the code (`modules/interviews/src/infrastructure/microsoft.ts`) posts an event and, when Microsoft refuses a repeat as a duplicate, looks up that one event by Credalent's own mark on it; it reads no other, and the account page says so. Microsoft has no narrower permission that creates an event.
5. **The event names nobody.** Subject "Interview · Round 1 · Senior AI Engineer", an empty body and no attendees, so Microsoft emails nobody and the candidate is contacted only by the invitation a person confirms (AGENTS.md 1.5). Credalent sets no recording and starts no transcript; the organisation's own Teams settings apply.
6. **One event per interview:** its `transactionId` is the interview's opaque id. Microsoft documents it as the way to avoid a second event on a retry, without saying what a repeat answers. Both likely answers, the first event or a refusal as a duplicate, end with the first event's link; the live check records which it is.
7. **Graph is asked before the scheduling transaction, never inside one.** When it fails the interview is scheduled all the same, without a link, and the dialog says so.
8. **Tokens:** only the refresh token is stored (`interviews.teams_connections`), sealed with AES-256-GCM under a key of its own in Key Vault (`teams-token-encryption-key`), behind row-level security. Access tokens live in memory for one use. No token, code, state, join link or Graph answer goes in a log, span, page address, error or audit value. The Microsoft account's name and email are never stored, only the organisation's name.
9. **It ends** when the member disconnects, leaves the workspace or changes to a role that schedules no interview, or when Microsoft ends the access: the row is deleted and audited.

## Consequences

- **The customer's Microsoft 365 admin may have to approve the app once**, when their tenant blocks user consent. The account page then says so and links are pasted until then.
- **Cost to Credalent: $0** (basis: projection). Creating a calendar event is not among Microsoft's metered Graph APIs; check it against Microsoft's metered list before accepting this ADR.
- **Data path:** the round and the job title go to the recruiter's own Microsoft 365 tenant, wherever that is hosted. No candidate data does.
- **Not covered:** moving or cancelling the interview does not change the calendar event (no ticket yet); a refused save after the event was made leaves it in the recruiter's calendar.
- The app registration, its credential and the encryption key are the owner's ([runbook](../runbooks/microsoft-teams-app.md)).
