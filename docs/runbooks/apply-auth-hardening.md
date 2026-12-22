# Applying the authentication hardening (PR #1270)

The owner's steps that go with PR #1270: AIV-P1-396 second factor, AIV-P1-398 sessions, AIV-P1-399 sign-out and secrets, AIV-P1-417 connector grants, AIV-P1-409 candidate link and AIV-P1-408 delete link. Agents never write Key Vault, change the tenant or apply infrastructure (CLAUDE.md 7). Do the steps in this order: the app refuses to start, or locks operators and admins out, if a step is skipped.

Names used below: `<env>` is `dev`, `test` or `pilot`. `<vault>` is `kv-credalent-<env>-<suffix>`; find it with `az keyvault list -g rg-credalent-nonprod --query "[].name" -o tsv` (the pilot: its own group). `<web fqdn>` is the web app's host; find it with `az containerapp show -g rg-credalent-nonprod -n ca-credalent-web-<env> --query properties.configuration.ingress.fqdn -o tsv`.

Sign in with MFA first: `az login`, then `az account set -s <subscription>`. You need Key Vault Secrets Officer on each vault and Application Administrator in the External ID tenant.

## 1. Second factor in the External ID tenant (AIV-P1-396)

Without this, operators cannot open `/ops`, and admins cannot open settings or take admin-only actions once the PR is deployed. An admin's second factor counts for 12 hours.

1. In the Entra admin center for the External ID tenant: **Authentication methods**, turn on **Email OTP** as a second factor.
2. **Groups**, create the security group "Credalent operators" and add each operator's tenant account (the emails in `platform-operator-emails`).
3. **Conditional Access**, new policy "Credalent: require MFA":
   - Users: the "Credalent operators" group and every workspace admin. The simplest choice, which the pilot accepts: all users.
   - Target resources: the recruiter app registration (`AUTH_ENTRA_CLIENT_ID`).
   - Grant: require multifactor authentication.
   - Turn it on.
4. **Check what the ID token says.** Sign in once on dev with the second factor. Then, in the tenant: **Sign-in logs**, open that sign-in, **Authentication details** (it lists the password and the email code), and **Additional details**, where the token's `amr` shows. If `amr` lists `mfa`, nothing more is needed. If it does not, note the `acr` value the sign-in shows after the second factor, and pass it at the next apply as the Bicep parameter `entraMfaAcr` (it sets `AUTH_ENTRA_MFA_ACR`; it is not a secret). Record the value in [recruiter sign-in](recruiter-sign-in.md).

**Dev and test waive an admin's second factor (owner, 18 Dec 2026).** `ADMIN_SECOND_FACTOR=off` (Bicep `adminSecondFactor`, false by default; `pilot.bicepparam` sets true) lets a workspace admin open Settings and take admin-only actions without a second factor. The app refuses to start with it off in `pilot` or `prod`, and `/ops` keeps its own second factor. To switch it on dev now, without a full infra apply: `az containerapp update -g rg-credalent-nonprod -n ca-credalent-web-dev --set-env-vars ADMIN_SECOND_FACTOR=off`.

## 2. Sign-out returns to the app (AIV-P1-399)

Add the post-logout address to the recruiter app registration, for each environment:

```sh
APP_ID=<AUTH_ENTRA_CLIENT_ID of the environment>
CURRENT=$(az ad app show --id "$APP_ID" --query web.redirectUris -o tsv | tr '\n' ' ')
az ad app update --id "$APP_ID" --web-redirect-uris $CURRENT "https://<web fqdn>/sign-in"
```

Run this signed in to the External ID tenant (`az login --tenant <tenant id> --allow-no-subscriptions`). The portal works too: the app registration's **Authentication**, under **Web**, **Add URI**. Until it is added, sign-out ends on the tenant's own "signed out" page.

## 3. Key Vault secrets, before the merge (AIV-P1-408, AIV-P1-399)

Write each value straight from `openssl` into the vault. Never echo it, paste it into a file the repository tracks, or put it in an issue.

```sh
# The delete-data links' keys: version 1, current first (AIV-P1-408). Every environment.
az keyvault secret set --vault-name <vault> --name delete-link-keys \
  --value "$(printf '1:%s' "$(openssl rand -base64 32)")" --query id -o tsv

# The candidate side's own session secret (AIV-P1-399). Every environment whose apply sets entraCandidateClientId.
az keyvault secret set --vault-name <vault> --name candidate-auth-secret \
  --value "$(openssl rand -base64 32)" --query id -o tsv
```

`--query id` prints only the secret's id, never its value. `infra/modules/web.bicep` references `delete-link-keys` in every environment, and `candidate-auth-secret` only when `entraCandidateClientId` is set. A reference to a missing secret stops the revision from starting.

## 4. Merge and deploy (owner's word)

1. Merge PR #1270 when its CI is green.
2. Apply the infrastructure for each environment ([infra/README.md](../../infra/README.md)), so the web app gets `DELETE_LINK_KEYS`, `CANDIDATE_AUTH_SECRET` and, when set, `AUTH_ENTRA_MFA_ACR`. A release alone swaps only the image.
3. `gh workflow run release --ref main -f promote=true`. It builds once, migrates and deploys dev, then test. The migrations add `identity.user.sessions_valid_after`, the grant's `workspace_id` and `scope`, the audit actions, `candidate_accounts.link_code` and `candidates.deletion_confirmation`. Each is forward-only and adds columns or tables only.
4. Confirm the release's smoke steps passed (`/api/ready` on the public URL).
5. The pilot, after approval: `gh workflow run deploy-pilot --ref main`. The pilot refuses to start without `delete-link-keys`, and without `candidate-auth-secret` when candidate sign-in is configured.

## 5. Smoke checks after the deploy

Run them on dev, then test, with synthetic accounts only:

| Check                                                            | Expected                                                                                  |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| An operator signs in with password and email code, opens `/ops`  | The console opens                                                                         |
| The same operator signs in with Google, opens `/ops`             | The console opens (a Google sign-in counts as the second factor, AIV-P1-456)              |
| A workspace admin opens Settings                                 | Settings open; without the second factor, the sign-in page says to sign in again with one |
| Account, "Sign out everywhere"                                   | Signed out here, and a second browser's next request goes to sign-in                      |
| Sign out                                                         | The browser goes through the tenant's sign-out and back to `/sign-in`                     |
| "Keep me signed in" unticked                                     | The session cookie has no expiry date (browser dev tools, Application, Cookies)           |
| A delete-data link from a candidate email (where OUTBOUND is on) | "We sent a code to the email we have for you."; the emailed code records the request      |
| Candidate sign-in (where the candidate site is open)             | Signs in; `/candidates/me` opens                                                          |
| ChatGPT or Claude connects                                       | The consent page shows the warning line, the workspace choice and "Read only"             |

## 6. Rotating secrets later

- **`AUTH_SECRET`** (`auth-secret`) and **`CANDIDATE_AUTH_SECRET`** (`candidate-auth-secret`) are comma lists, newest first: sessions are sealed with the first and opened with any. Write `<new>,<old>` without printing either value:

  ```sh
  OLD=$(az keyvault secret show --vault-name <vault> --name auth-secret --query value -o tsv)
  az keyvault secret set --vault-name <vault> --name auth-secret --value "$(openssl rand -base64 32),$OLD" --query id -o tsv
  unset OLD
  ```

  Restart the active revision (`az containerapp revision restart -g <group> -n ca-credalent-web-<env> --revision "$(az containerapp show -g <group> -n ca-credalent-web-<env> --query properties.latestRevisionName -o tsv)"`). After 30 days, the longest session, write the new value alone.

- **`delete-link-keys`**: write `2:<new>,1:<old>` the same way and restart. After 30 days, the life of a link, drop the old entry.

## Rollback

- **The app does not start after the apply:** a referenced secret is missing (`delete-link-keys`, or `candidate-auth-secret` with candidate sign-in set). Write it (step 3) and restart the revision.
- **Operators or admins are locked out:** the token proves no second factor. Check the Conditional Access policy covers them, then `amr` and `acr` (step 1.4). Do not turn the check off in code (dev and test have the `ADMIN_SECOND_FACTOR=off` switch above; never the pilot); for an emergency, roll back to the previous image (`az containerapp update -g <group> -n ca-credalent-web-<env> --image <previous image by digest>`). The migrations are expand-only, so the previous image runs on the new schema.
- **Everyone is signed out at once:** the session check reads the database on every request and fails closed. Check PostgreSQL first.
- **Connectors lost their write tools:** grants made before this change are read only. Reconnect in ChatGPT or Claude and choose "Read, and prepare changes".
