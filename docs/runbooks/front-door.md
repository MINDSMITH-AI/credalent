# Front Door and edge rate limits (owner, AIV-P1-402)

Off by default (`frontDoor` in `infra/main.bicep`). Turning it on adds a monthly Azure Front Door charge (check the
current price first) and moves the public address to the Front Door host.

`Standard_AzureFrontDoor` gives the rate rules only. The managed rule set needs `frontDoorSku=Premium_AzureFrontDoor`,
which costs far more.

## Every address that moves

`AUTH_URL` becomes the Front Door host, and the container app's own host answers 403. Change each of these that the
environment has on, in the same sitting:

| Address (`<host>` is the Front Door host)                                                    | Where it is set                                                                                           |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `https://<host>/api/auth/callback/entra`, `https://<host>/api/candidate-auth/callback/entra` | Entra recruiter and candidate app registrations, redirect URIs                                            |
| `https://<host>/api/auth/callback/google`                                                    | Google OAuth client, authorised redirect URIs                                                             |
| `https://<host>/sign-in` (post-logout)                                                       | Entra app registrations, redirect URIs ([apply-auth-hardening](apply-auth-hardening.md))                  |
| `https://<host>/api/webhooks/stripe`                                                         | Stripe webhook endpoint ([plus-payments](plus-payments.md)); a new endpoint has a new signing secret      |
| `https://<host>/api/teams/callback`, `https://<host>/api/teams/consent`                      | Teams app registration ([microsoft-teams-app](microsoft-teams-app.md))                                    |
| `https://<host>/r/github/callback`                                                           | GitHub proof OAuth app ([github-proof-sign-in](github-proof-sign-in.md))                                  |
| `https://<host>/api/mcp` (connector URL)                                                     | Each user's ChatGPT or Claude connector: remove it and add it again ([mcp-connector](mcp-connector.md))   |
| `https://<host>/api/webhooks/acs-email` (Event Grid)                                         | The apply moves the subscription; check delivery reports arrive ([delivery-reports](delivery-reports.md)) |

Links already emailed (evidence requests, invitations, interview time picks, shared packs, data deletion) carry the old
host and stop working: send the ones still needed again after the move.

## Turn it on (dev first)

1. See what would change:
   `az deployment group what-if -g rg-credalent-nonprod -p infra/dev.bicepparam -p frontDoor=true`
2. Add the Front Door host's addresses above to each provider, as each runbook does for the current host. The host is
   shown after the apply, so sign-in fails between steps 3 and 4.
3. Apply with `-p frontDoor=true`, then add `param frontDoor = true` to the parameter file in a PR so the next apply
   keeps it.
4. Read the host: `az afd endpoint list -g rg-credalent-nonprod --profile-name afd-credalent-dev --query "[].hostName"`.

## Check it

- `https://<front door host>/api/ready` answers 200.
- `https://<container app host>/sign-in` answers 403 (it did not pass the edge).
- 60 requests to `/oauth/token` in a minute from one address: the later ones answer 429.
- Sign in, upload a file, and submit a form. If a form fails with "Invalid Server Actions request", the forwarded host
  is not reaching the app: turn Front Door off again and report it.

## Turn it off

Apply with `frontDoor=false`, then delete the profile `afd-credalent-<env>` and the policy `wafcredalent<env>`: an
incremental deployment does not remove them.
