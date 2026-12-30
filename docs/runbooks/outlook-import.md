# Outlook folder import (AIV-P2-173, AIV-P2-174, AIV-P2-175)

With this set up, a recruiter connects their own Outlook in Settings, Integrations, links one folder to a job and gets its CVs, and new ones, as applications ([ADR-034](../adr/ADR-034-read-applications-from-a-recruiters-outlook-folder.md)). Without it Settings reads "Not set up", the job page shows nothing about Outlook and no mailbox is touched. Every step is the owner's (Entra, Key Vault and infrastructure).

## Owner steps, in order

1. **ADR-034**: accepted by the owner on 30 Dec 2026; nothing to do.
2. **App registration.** The same one as Teams ([Teams runbook](microsoft-teams-app.md), steps 1 and 2; do those first). Add:
   - Microsoft Graph, **Delegated**: `Mail.Read` (with `offline_access`, already there). No application permission for mail.
   - Redirect URI, platform Web, per environment: `https://<web address>/api/outlook/callback` (local: `http://localhost:3000/api/outlook/callback`).
   - **Publisher verification** (a Microsoft AI Cloud Partner Program account and a verified domain). Without it most tenants refuse user consent.
3. **One secret per environment,** in that environment's vault, a different key in each:

   ```sh
   az keyvault secret set --vault-name <vault> --name outlook-token-encryption-key --value "$(openssl rand -base64 32)" -o none
   ```

   `teams-client-secret` and `teams-token-encryption-key` must exist too (Teams runbook, step 3).

4. **Apply the infrastructure** with both variables, and pass them on every later apply (an apply without them turns the feature off). A release alone does not turn it on. The pilot passes neither.

   ```sh
   export TEAMS_CLIENT_ID=<application (client) id>
   export OUTLOOK_ENABLED=true
   az deployment group what-if -g rg-credalent-nonprod -n credalent-dev -p infra/dev.bicepparam
   ```

5. **Public address for notifications.** Microsoft posts to `https://<web address>/api/webhooks/outlook/...`, built from `AUTH_URL` (web) and `APP_ORIGIN` (worker). Check that the Front Door rules do not block a JSON post there.

| App setting                    | Where the value comes from                                    |
| ------------------------------ | ------------------------------------------------------------- |
| `TEAMS_CLIENT_ID`              | your shell, Bicep parameter `teamsClientId` (web, worker)     |
| `TEAMS_CLIENT_SECRET`          | Key Vault secret `teams-client-secret` (web, worker)          |
| `OUTLOOK_TOKEN_ENCRYPTION_KEY` | Key Vault secret `outlook-token-encryption-key` (web, worker) |
| `AUTH_URL`, `APP_ORIGIN`       | already set                                                   |

## The live check

Tests stub Microsoft, so these can only be seen for real. On dev, with a Microsoft 365 work mailbox holding only synthetic messages; write the answers on the tickets.

1. Settings, Integrations, "Connect Outlook": consent lists reading mail and nothing about sending. It reads "Connected"; the address bar holds no code.
2. On a job, "Bring in candidates", link a folder with a few synthetic CVs, one in a subfolder and one non-CV attachment. The count matches; the CVs arrive held with source "Outlook"; the other file is under "Needs review"; the subfolder's CV is not there.
3. Drag one more email with a synthetic CV into the folder: it arrives within a minute or so. A minute or so means Graph notified; up to 15 minutes means only the sweep found it (check the web app's `/api/webhooks/outlook` requests answer 202).
4. Check two things no test can, as only Microsoft answers them: that a subscription is accepted with the folder id percent-encoded in its `resource` (no refusal in the logs, and mail arrives within a minute), also for a second job on the same folder (a 409 there means that job is read by the sweep alone); and what the job shows after the linked folder is moved to Deleted Items (its id stays, so expect it to be read on; if that is wrong for the owner, it needs a ticket).
5. Turn the link off; a new email is not imported. Disconnect.
6. Search the last hour's logs and traces for the file name, the sender and `eyJ`: nothing.

## Rotating and turning off

- **Encryption key:** a new key cannot open the stored tokens, so each recruiter reconnects; the job says "New mail is not being imported. Reconnect Outlook." The notification secret is derived from it too: a renewal keeps the old one, so connecting again drops each of that recruiter's subscriptions and the next read makes a new one.
- **Off:** apply without `OUTLOOK_ENABLED`. Applications already filed stay.
