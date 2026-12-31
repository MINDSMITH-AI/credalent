# Environments: local, dev, test and pilot

AIV-P1-130. What each environment is for, who may deploy to it, what data it may hold, how to reach it and how to reset test. The decision behind them is [ADR-017](../adr/ADR-017-environments-and-telemetry.md); the resources are listed in [`infra/README.md`](../../infra/README.md). Production comes with the launch epic AIV-P5-E03 (#34) and is not described here.

## The four environments

| Environment | What it is for                                                                                                     | Where it runs                                          | Data                                                                                                                                                                                | `APP_ENV` |
| ----------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| local       | Writing and testing code                                                                                           | A developer's machine, Docker PostgreSQL 17            | Synthetic only: the cast of `tools/seed`                                                                                                                                            | `local`   |
| dev         | The first deployed copy of every release; the one-job recruiter flow must keep working here end to end (CLAUDE.md) | `rg-credalent-nonprod`, UAE North                      | May hold real people, candidates and employees alike, that the owner or workspace members add (AGENTS.md 1.1, owner, 10 and 16 Dec 2026). Its resources are tagged `data=synthetic` | `dev`     |
| test        | The customer's environment and the demo: what a release must pass before the pilot                                 | `rg-credalent-nonprod`, UAE North, beside dev          | Synthetic only. Every promotion reseeds the demo workspace                                                                                                                          | `test`    |
| pilot       | The recruiter pilot                                                                                                | `rg-credalent-pilot`, UAE North, its own of everything | Real candidate data (`data=personal`). Nothing crosses between the pilot and non-prod: no data, database, vault, identity or backup; only container images, by digest               | `pilot`   |

Dev and test each have their own web app, worker, AI service, migrate job, identities, Key Vault, Application Insights, queues, storage and email. They share one VNet, one Container Apps environment, one PostgreSQL server (databases `credalent_dev` and `credalent_test`, kept apart by each database's `CONNECT` grant), one Log Analytics workspace and one AI resource. Because the server is shared, a restart, an outage or a full disk hits both.

What the app does differently per environment is decided by `APP_ENV` and the settings beside it. The names of every setting, and where each value comes from, are in [`infra/env/dev.env.example`](../../infra/env/dev.env.example), [`test.env.example`](../../infra/env/test.env.example) and [`pilot.env.example`](../../infra/env/pilot.env.example); the local ones are in the repository-root [`.env.example`](../../.env.example). The files hold names only (AGENTS.md 1.11) and `infra/scripts/env-files.test.mjs` keeps them in step with the code.

| Setting (Bicep parameter)                                     | dev                          | test                | pilot                                        |
| ------------------------------------------------------------- | ---------------------------- | ------------------- | -------------------------------------------- |
| Candidate site closed, no price or plan (`pilotMode`)         | no                           | yes                 | yes                                          |
| Email, invitations and public listings leave (`outbound`)     | yes                          | yes                 | no, until the owner decides (AIV-P1-212)     |
| Defender scans every upload (`malwareScanning`)               | no                           | no                  | yes; the app refuses to start without it     |
| A workspace admin needs a second factor (`adminSecondFactor`) | no                           | no                  | yes; the app refuses to start without it     |
| `gpt-main` deployment type                                    | Global Standard              | the same deployment | regional Standard in UAE North, never Global |
| Short drafting tasks run on `gpt-light` (`aiLightDeployment`) | no                           | no                  | no; it has no `gpt-light`                    |
| Share of traces kept                                          | all                          | all                 | half                                         |
| Alerts go to                                                  | the team address, severity 3 | the same            | the owner, severity 1–2                      |

`aiLightDeployment` sets `AI_LIGHT_DEPLOYMENT=on` on the web app and the worker (AIV-P1-791). Turn it on for dev or test only after the light tasks pass live on `gpt-light` ([ADR-006](../adr/ADR-006-ai-on-azure-foundry.md) points 1 and 8): first `aiLightModel = true` creates the deployment on the non-prod AI resource and changes nothing in the apps, then `APP_ENV=dev AI_LIGHT_DEPLOYMENT=on pnpm ai:eval --live --task <task>` for each of them, on the owner's word. Before `aiLightModel`: check that UAE North offers `gpt-4.1-nano` (`az cognitiveservices model list -l uaenorth`), and the owner accepts Global Standard for `gpt-light` in ADR-006 point 1, as three of its tasks read candidate evidence and AGENTS.md 1.10's exception names `gpt-main` alone.

Sign-in: dev and test use the `credalentdev` External ID tenant, test with its own redirect URI (ADR-017, answer 5). The pilot's tenant was still open when ADR-017 was accepted (answer 7): the owner decides it before the pilot is applied ([pilot environment](pilot-environment.md), step 2).

## Who may deploy

| What                                             | Who                                                                                                                                                                      | How                                                                                   |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| Code to dev                                      | The owner, or an agent on the owner's word ("merge when green and deploy", CLAUDE.md rule 5). Never automatic                                                            | `gh workflow run release --ref main`, once `main`'s `pr` run for the commit is green  |
| Code to test                                     | The owner, or an agent on the owner's word to promote. Test moves only on a promotion, and only after the full end-to-end suite and dev's smoke test passed (AIV-P1-721) | `gh workflow run release --ref main -f promote=true`                                  |
| Code to the pilot                                | The owner only: the `pilot` GitHub environment waits for the owner's approval, and the pilot's deploy identity trusts that environment alone                             | `gh workflow run deploy-pilot --ref main`, then approve on the run page               |
| Infrastructure (a Bicep apply), Key Vault, Entra | The owner only, in every environment. Agents write and lint the Bicep and hand over a checklist ([infrastructure for agents](infra-for-agents.md))                       | [`infra/README.md`](../../infra/README.md), [pilot environment](pilot-environment.md) |

Each environment's deploy identity (`id-credalent-cicd-<env>`) signs in from its own GitHub environment only, with deployment branches limited to `main`. The stages, promotion and rollback are in the [release runbook](release.md).

## How to reach each one

- **Local:** `pnpm dev`, then `http://localhost:3000` ([local development](local-development.md)).
- **The web app on Azure:** `https://ca-credalent-web-<env>.<the Container Apps environment's default domain>`. The domain is given by Azure at the first apply, so the full address is not in the repository: it is the apply's `webFqdn` output, and the owner keeps it in the GitHub environment variables `DEV_WEB_URL` and `TEST_WEB_URL`. To read it again (read-only, signed in to the subscription):

  ```sh
  az containerapp show -g rg-credalent-nonprod -n ca-credalent-web-dev --query properties.configuration.ingress.fqdn -o tsv
  ```

  Who holds a sign-in to the subscription is not recorded in the repository; ask the owner.

- **Is it up, and which commit runs:** `GET /api/health?commit=<sha>` answers 200 when that commit runs and 409 when another does (it prints no commit), and does not ask the database; `GET /api/ready` answers 200 only when the database answers. The deploy's smoke test (`infra/scripts/smoke.mjs`) checks both.
- **Signing in:** recruiters and candidates sign in through the environment's tenant ([recruiter sign-in](recruiter-sign-in.md), [candidate sign-in](candidate-sign-in.md)); the candidate site answers 404 where pilot mode is on. Operators use `/ops` ([operator console](operator-console.md)). On test, the release's own account (`E2E_RECRUITER_EMAIL`, a secret of the GitHub environment `test`) and the team's addresses in `SEED_ADMIN_EMAILS` are admins of the demo workspace after every promotion ([pilot gate run](pilot-gate-run.md)).
- **The worker and the AI service** have no public address. The worker's probes answer on its internal port; the AI service takes calls from the web app only, inside the Container Apps environment.
- **The database** has no public access and no password sign-in. Nothing reaches it from a laptop: migrations and seeds run as Container Apps jobs inside the VNet (`job-credalent-migrate-<env>`, `job-credalent-seed-test`). Restoring a copy: [restore drill](restore-drill.md).
- **Logs, traces, dashboards and alerts:** Application Insights `appi-credalent-<env>` and the workbooks "Credalent monitoring · `<env>`" and "Credalent AI quality · `<env>`" in the resource group. What each alert means and what to do: [monitoring](monitoring.md).

## Resetting test

Test is reset by reseeding its demo workspace. The seed job `job-credalent-seed-test` runs `node tools/seed/src/cli.ts --reset` from the release's migrate image, as the app role under row-level security: it purges the demo workspace (the seeded recruiter's active workspace, and only because it is flagged synthetic), then seeds the synthetic cast again. Workspaces that people created on test themselves are not touched.

- **Every promotion does it.** The `test-stage` job of a `release` run with `-f promote=true` reseeds test before its specs run, and makes the release's test account and the `SEED_ADMIN_EMAILS` addresses admins of the demo workspace. Admins added by hand are lost at each promotion; add their addresses to that secret instead (owner).
- **By hand (owner; it starts a job on Azure, so never an agent):**

  ```sh
  RG=rg-credalent-nonprod sh infra/scripts/run-job.sh job-credalent-seed-test
  ```

  To add admins, pass an execution template as the second argument, written outside the repository and deleted afterwards ([pilot gate run](pilot-gate-run.md), "The seed job"). The job's output is in Log Analytics (`ContainerAppConsoleLogs_CL`); it logs counts, never addresses.

The seed refuses to run where `APP_ENV` is not `local`, `dev` or `test`, so the pilot can never be reseeded. There is no seed job for dev: seeding dev is the owner's step in [`infra/README.md`](../../infra/README.md) ("First deploy, in order", step 6), run without `--reset`. Dev may hold real people, so nothing there is purged without the owner.

To empty test completely (every workspace, not only the demo), no script exists in the repository. It is an owner step to design if it is ever needed; do not improvise it against the shared server.

## Related runbooks

[Release](release.md) · [Monitoring](monitoring.md) · [Infrastructure for agents](infra-for-agents.md) · [Pilot environment](pilot-environment.md) · [Pilot gate run](pilot-gate-run.md) · [Restore drill](restore-drill.md) · [Retiring the legacy dev environment](retire-legacy-dev.md) · [Our own CI runner](self-hosted-runner.md)
