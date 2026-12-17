# GitHub sign-in for account proof (AIV-P2-111)

A candidate signs in with GitHub on the upload page to prove an account is theirs. Without this setup the pages work, no sign-in is offered to complete, and sending does not wait for it. The steps are the owner's (Key Vault and infrastructure).

1. In GitHub, register an **OAuth app** (not the GitHub App that reads repositories) for the environment. It asks for no scopes. Set its authorisation callback URL to `<the web app's AUTH_URL origin>/r/github/callback`. That one URL serves both the emailed link and the signed-in candidate.
2. Put its client id and a client secret in the environment's Key Vault as `github-proof-id` and `github-proof-secret`. Never write either anywhere else.
3. Only then deploy the infrastructure with `githubProofEnabled=true` ([`infra/main.bicep`](../../infra/main.bicep)); the web app gets them as `GITHUB_PROOF_CLIENT_ID` and `GITHUB_PROOF_CLIENT_SECRET`. Set it in the environment's `infra/<env>.bicepparam`; with it on and a secret missing, the deployment of the web app fails.

To rotate: add a new client secret in GitHub, set the new version of `github-proof-secret`, restart the web revision, then delete the old secret in GitHub.

Locally, set the two variables in `.env.local` ([`.env.example`](../../.env.example)). Tests use a fake GitHub host and need neither.
