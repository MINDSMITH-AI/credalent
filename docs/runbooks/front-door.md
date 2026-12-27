# Front Door and edge rate limits (owner, AIV-P1-402)

Off by default (`frontDoor` in `infra/main.bicep`). Turning it on adds a monthly Azure Front Door charge (check the
current price first) and moves the public address to the Front Door host.

`Standard_AzureFrontDoor` gives the rate rules only. The managed rule set needs `frontDoorSku=Premium_AzureFrontDoor`,
which costs far more.

## Turn it on (dev first)

1. See what would change:
   `az deployment group what-if -g rg-credalent-nonprod -p infra/dev.bicepparam -p frontDoor=true`
2. Add the Front Door host's `/api/auth/callback/...` addresses to the sign-in app registrations (Entra, and Google and
   GitHub if on), as each provider's runbook does for the current host. The host is shown after the apply, so sign-in
   fails between steps 3 and 4.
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
