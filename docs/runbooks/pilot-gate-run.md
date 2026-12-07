# Pilot gate: J0 to J4 on Azure dev

AIV-P2-034 (#148) needs "J0, J1, J2, J3 and J4 run against Azure dev, all pass with no serious or critical axe violations", with the recorded run linked in the ticket. This is how that run is made. The run is a walk over the screens: it checks that each J0 to J4 recruiter screen loads and passes axe, and it does not run the journeys' steps. It writes no workspace data and is for synthetic data only: never run it once dev holds non-synthetic data.

## What runs on dev, and what cannot

The e2e suite (`tests/e2e/src`) cannot run against a deployed URL as it is: it signs in through a mocked tenant (`mock-oidc.ts`, `auth.ts`), and the specs that write data set up and check rows straight in the database (`seed.ts`, `workspaces.ts`, `confirmedBatch.ts`, `databaseUrl`). Dev has real Entra sign-in and a database no test may reach.

| Run                                                                                                                  | Where                                                       | Covers                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/e2e/deployed/` (`sign-in.setup.ts`, `journeys.deployed.spec.ts`; config `playwright.deployed.config.ts`)      | Dev, real Entra, browser only                               | J0 sign-in and sign-out; every J1 to J4 recruiter screen the seeded workspace has (jobs, rubric, inbox, ranking, evidence, a candidate profile, interviews, decision packs, candidates, talent pool, value dashboard) loads (ok response, no not-found page), axe light and dark, serious and critical violations fail |
| `pilot-journey.spec.ts`, `pilot-fresh-job.spec.ts`, `pilot-a11y.spec.ts`, `record-decisions.spec.ts`, `desk.spec.ts` | CI only (harness database, `pilot-mode` and gallery shards) | The write path: create a job, approve its rubric, CVs, ranking, Compare, scorecard, decision pack, record a decision; they write rows through module contracts because the harness has no Blob storage or worker                                                                                                       |
| the rest of `tests/e2e/src` (about 100 specs: mocked sign-in, seeded cast of `seed.ts`)                              | CI only                                                     | Per-screen behaviour; each needs the harness seed                                                                                                                                                                                                                                                                      |

The write path on dev itself (create a job, approve, interview, decide, record a hire) is the ticket's first scenario, done by hand by the pilot team and recorded in the ticket; the Playwright run does not drive it, because it would leave synthetic rows on a shared database and AI calls that cost budget.

## Run it

You need one synthetic recruiter account in dev's Entra tenant that is a member of the seeded workspace.

1. **In GitHub (owner):** in the environment `dev`, add the variable `DEV_WEB_URL` (`https://<web fqdn>`, the address `dev-journeys` signs in to) and the secrets `E2E_RECRUITER_EMAIL` and `E2E_RECRUITER_PASSWORD`. The URL is a variable, not a workflow input, so the password can only go to the address the owner set. The password page is the tenant's, so the account must use email and password ([recruiter-sign-in.md](recruiter-sign-in.md)); create it in the portal or through Graph, never reuse a person's account, and never put either value in the repository.
2. Actions > **dev-journeys** > Run workflow. The run takes a few minutes.
3. The recorded run is the artifact **dev-journeys-report** on that run (kept 14 days): `playwright-report/index.html` (open it with `pnpm exec playwright show-report`); the deployed config records no trace, screenshot or video in any project (a trace would carry the session cookie), so the report lists results only; debug a failure by running the spec locally with a trace. Its saved session (`tests/e2e/.auth`, git-ignored) is never uploaded. Link the run in the ticket and, if it must outlive 14 days, save the report with it.

From a machine instead: `E2E_BASE_URL=https://<web fqdn> E2E_RECRUITER_EMAIL=... E2E_RECRUITER_PASSWORD=... pnpm --filter @credalent/tests-e2e e2e:deployed` (after `playwright install chromium`); the report is `tests/e2e/playwright-report`.

## Known limits

- The Microsoft sign-in page is driven by role and label (email, Next, password, Sign in, "Stay signed in?") and has not met the live tenant yet. If the first run fails at sign-in, fix `sign-in.setup.ts`; the rest does not depend on it.
- The spec fails, by design, if the workspace has no job, candidate or interview: seed dev first (the `pnpm db:seed` row in [local-development.md](local-development.md), run by the owner).
- Entra's smart lockout can lock the account after repeated wrong passwords; use a dedicated account.

## Test environment: the seeded suite and the nightly journey (AIV-P1-123)

The same config also runs, on the test environment only (it writes synthetic rows and spends AI calls), the project `stage` (`test-stage.stage.spec.ts`, tagged `@deployed`: the reseeded "Senior AI Engineer" ranking at the figures [personas.md](../00-product/personas.md) lists, then a new job, its approved rubric, two synthetic CVs and a ranked list showing "backed by evidence" and "if claims hold") and the project `nightly` (`nightly.journey.spec.ts`, tagged `@journey`: five CVs, no fixed figure, since the scores come from live AI calls). `e2e:deployed` is still `journeys` only, so `dev-journeys` writes nothing. The CVs are one-page PDFs built in `tests/e2e/deployed/steps.ts` from persona names; no file is committed. `.github/workflows/nightly-journey.yml` runs `e2e:nightly` at 02:00 UTC and on request.

**Owner's inputs (once):**

1. Create `recruiter.e2e@example.com` in the non-prod External ID tenant: email and password, **no MFA**, never a person's account.
2. In the GitHub environment `test`: the secrets `E2E_RECRUITER_EMAIL` and `E2E_RECRUITER_PASSWORD`, and the variable `TEST_WEB_URL` (`https://<web fqdn>`).
3. Apply the Bicep for the seed job (`job-credalent-seed-test`, created only when `env == 'test'`; `infra/modules/database.bicep`). No manual seed run: every release reseeds test and makes the account an admin of the demo workspace.
4. Optional, the test environment secret `SEED_ADMIN_EMAILS`: the team's own sign-in addresses, comma-separated. Every release's `--reset` wipes the demo workspace, so admins added by hand are lost; the release adds these (with the e2e address) again.

**The seed job.** It runs `node tools/seed/src/cli.ts --reset` from the migrate image (the whole install stage already holds `tools/seed`, so no new image is built or pushed), as the app role under row-level security, with `APP_ENV=test`. The seed refuses any other value than `local`, `dev` or `test` (`tests/integration/src/seed.test.ts`, "APP_ENV pilot writes nothing"). `SEED_ADMIN_EMAILS` is never in the job: the release's `test-stage` job adds it (the e2e address plus the secret above) to an execution template in `$RUNNER_TEMP`, deleted after the start. By hand: `RG=rg-credalent-nonprod sh infra/scripts/run-job.sh job-credalent-seed-test /path/outside/repo/seed-run.json` (the template repeats the container's `name`, `image`, `command`, and `env` with the extra `SEED_ADMIN_EMAILS`). Before and after the suite, the release checks that test's `COMMIT_SHA` is the release's commit, and a release run waits for the previous one (`concurrency: release`), so the stage never tests another deployment; the CVs use `e2e.cv<n>@example.com`, which the cast never uses, so intake never merges them into a seeded person.

**Flake policy.** Deployed runs retry once (`retries: 1`). A spec that passes only on its retry is listed under "Passed on retry" in the run summary and filed as a `bug` named "Flaky spec: ..." by `infra/scripts/notify-failure.mjs`, then ticketed and fixed. A spec is never skipped, quarantined or given a longer timeout without a ticket and a written reason (AGENTS.md 2.7). A red run opens or updates one issue per workflow ("Nightly pilot journey failed", "Test stage failed") with the run URL and spec names only, and the next green run closes it.
