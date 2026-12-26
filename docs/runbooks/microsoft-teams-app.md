# The Microsoft Teams app (AIV-P1-198, AIV-P2-100)

With this set up, a recruiter connects their own Microsoft Teams on "Your account" and Credalent creates the Teams meeting when they schedule a video round ([ADR-020](../adr/ADR-020-create-teams-meetings-with-delegated-graph.md)). After the call it can fetch the transcript for the interviewer, once the customer allows it. Without it everything works as before: the account page says Teams is not available yet and the Schedule dialog takes a pasted link. Every step is the owner's (Entra, Key Vault and infrastructure).

## Owner steps, in order

### 1. Pick the tenant (your decision)

The app must live in a **workforce** Microsoft Entra tenant: the ordinary kind that comes with Microsoft 365 or an Azure sign-up. Not the External ID tenant recruiters sign in to, which cannot host an app other companies use. The tenant your Azure subscription belongs to is a workforce tenant and works; a tenant of its own for Credalent is tidier, as its name and verified domain are what customers' admins see when they approve the app. Record the choice on #751.

### 2. Register the app

In that tenant: Entra admin centre → App registrations → New registration.

- **Name:** Credalent (customers see it on Microsoft's consent page).
- **Supported account types:** "Accounts in any organizational directory (Any Microsoft Entra ID tenant - Multitenant)". Not the one that adds personal Microsoft accounts.
- **Redirect URIs,** platform **Web**, one per environment, exactly:
  - dev: `https://<dev web address>/api/teams/callback`
  - test: `https://<test web address>/api/teams/callback`
  - local: `http://localhost:3000/api/teams/callback`
  - and, for each of the three, the same address ending in `/api/teams/consent` (the approval of a customer's admin)

  The web address is each environment's `AUTH_URL`: `az containerapp show -g rg-credalent-nonprod -n ca-credalent-web-dev --query properties.configuration.ingress.fqdn -o tsv` (and `-test`).

- **API permissions** → Microsoft Graph → **Delegated**: `Calendars.ReadWrite`, `User.Read`, `offline_access`, `openid`, `profile`. And → **Application**: `OnlineMeetings.Read.All`, `OnlineMeetingTranscript.Read.All`. Nothing else. Do not press "Grant admin consent" unless this tenant is also the one whose Teams you will test with.
- **Certificates & secrets** → New client secret, 12 months or less. Copy its **Value** (not the Secret ID); it shows once. Put its expiry in your calendar.

Note the **Application (client) ID** on the Overview page.

### 3. Write the two secrets, in each environment's vault

Dev first, then test. Use the environment's own vault, `kv-credalent-<env>-<6 characters>`, and a different encryption key in each.

```sh
az keyvault secret set --vault-name <vault> --name teams-client-secret --value '<the secret Value from step 2>' -o none
az keyvault secret set --vault-name <vault> --name teams-token-encryption-key --value "$(openssl rand -base64 32)" -o none
```

Both must exist before step 4: a Key Vault reference to a missing secret fails the apply of the web app.

### 4. Apply the infrastructure

The release only changes the images, so **a release alone does not turn Teams on**: the setting comes with an apply ([infra/README](../../infra/README.md#apply-owner-approved)). Export the usual variables, plus the client ID, with `IMAGE_TAG` set to the version running now:

```sh
export TEAMS_CLIENT_ID=<application (client) id>
az deployment group what-if -g rg-credalent-nonprod -n credalent-dev -p infra/dev.bicepparam
az deployment group create  -g rg-credalent-nonprod -n credalent-dev -p infra/dev.bicepparam
```

The what-if should show only the web app and the worker changing: two new secrets and three new settings on the web app, one secret and two settings on the worker. Then the same for test. **Pass `TEAMS_CLIENT_ID` on every later apply too:** an apply without it takes the settings away and turns Teams off. The pilot does not pass it.

| App setting                  | Where the value comes from                                               |
| ---------------------------- | ------------------------------------------------------------------------ |
| `TEAMS_CLIENT_ID`            | your shell, through the Bicep parameter `teamsClientId` (web and worker) |
| `TEAMS_CLIENT_SECRET`        | Key Vault secret `teams-client-secret` (web and worker)                  |
| `TEAMS_TOKEN_ENCRYPTION_KEY` | Key Vault secret `teams-token-encryption-key` (web)                      |
| `AUTH_URL`                   | already set; the redirect URIs are built from it (web)                   |

If the new version of the web app does not start, its log names the setting that is missing or malformed (never its value) and the old version keeps serving. An encryption key must be 32 bytes in base64: 44 characters ending in `=`.

Locally, put the three `TEAMS_` settings and `AUTH_URL=http://localhost:3000` in `.env.local`.

## What a customer's admins do for transcripts

Once per customer; for the live check, you do it in the tenant whose Teams you test with.

1. **Approve the app.** A Credalent workspace admin opens Settings → Workspace → "Interviews" → "Allow Teams transcripts" and signs in there as (or with) their Microsoft 365 Global Administrator or Privileged Role Administrator. It must be the same browser, within ten minutes. The address it opens is `https://login.microsoftonline.com/organizations/v2.0/adminconsent?client_id=<client id>&scope=https://graph.microsoft.com/.default&redirect_uri=<origin>/api/teams/consent&state=…`.
2. **Say whose meetings it covers.** Microsoft gives no meeting to an app without a Teams [application access policy](https://learn.microsoft.com/en-us/graph/cloud-communication-online-meeting-application-access-policy). In Teams PowerShell, as a Teams administrator, for each recruiter who organises interviews:

   ```powershell
   Connect-MicrosoftTeams
   New-CsApplicationAccessPolicy -Identity Credalent-transcripts -AppIds "<client id>" -Description "Credalent reads the transcripts of interviews these people organise"
   Grant-CsApplicationAccessPolicy -PolicyName Credalent-transcripts -Identity "<the recruiter's user object id>"
   ```

   It can take 30 minutes to apply. Until then the scorecard reads "Teams access was removed by your Microsoft 365 admin.", which is how Microsoft's refusal looks for both.

## The five-minute live check

Tests stub Microsoft, so these can only be seen for real. Use a Microsoft 365 work account with Teams, on dev, with the synthetic cast, and write the answers on the ticket.

1. "Your account" → "Connect Microsoft Teams" → sign in and approve. It reads "Connected as a work account in …" and the address bar holds no code.
2. Schedule a video-call round that has no time, with "Create a Teams meeting" ticked. The event is in your Outlook calendar with the round and the job in its title and nobody invited, and nobody got an email.
3. Open the interview's live page: "Join the call in Teams" opens the meeting. If the dialog said "Teams could not create the meeting" although the event is in your calendar, the join link's host is one Credalent does not accept yet: note the host.
4. **What a repeated `transactionId` answers.** In [Graph Explorer](https://developer.microsoft.com/graph/graph-explorer), send the same `POST /me/events` body twice with one `transactionId`: note whether the second answer is the first event or an error, and which (the code handles the first event, and 409), and that the calendar has one event.
5. **Whether transcription is allowed by default.** In the meeting, More → Record and transcribe: "Start transcription" should be available. If it is off, note it: the code then has to allow it, with `OnlineMeetings.ReadWrite`.
6. **The transcript.** Allow transcripts (above). Schedule a video round for now, open the candidate's page and agree to the transcript, join the call from the live page and, as a guest in another browser, as the candidate. Start the transcription, say two sentences each, stop, leave. "End interview and review", then "Get the Teams transcript" on the scorecard (or wait 15 minutes): it reads "Teams transcript received" with a number of lines. Note whether the roles are right, or whether it asked who the candidate is: Microsoft does not document how a guest is listed.
7. Search the last hour's logs and traces for `meetup-join` and for a sentence you said: nothing.
8. "Your account" → "Disconnect". The Schedule dialog no longer offers the meeting, and the interview keeps its link.

If Microsoft says your admin must approve the app, that is the customer's step: their admin opens `https://login.microsoftonline.com/<their tenant id>/adminconsent?client_id=<client id>` once.

## Rotating and turning off

- **Client secret:** add a new one on the app registration, set a new version of `teams-client-secret`, restart the web app's and the worker's revisions, then delete the old one.
- **Encryption key:** a new key cannot open the stored tokens, so everyone connects again: the next video round each of them schedules is saved without a meeting and asks them to reconnect.
- **Off:** apply without `TEAMS_CLIENT_ID`. Pasted links, meetings already created and transcripts already fetched keep working.
