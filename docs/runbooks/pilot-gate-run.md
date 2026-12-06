# Pilot gate: J0 to J4 on Azure dev

AIV-P2-034 (#148) needs "J0, J1, J2, J3 and J4 run against Azure dev, all pass with no serious or critical axe violations", with the recorded run linked in the ticket. This is how that run is made. It is read-only and synthetic-data only.

## What runs on dev, and what cannot

The e2e suite (`tests/e2e/src`) cannot run against a deployed URL as it is: it signs in through a mocked tenant (`mock-oidc.ts`, `auth.ts`), and the specs that write data set up and check rows straight in the database (`seed.ts`, `workspaces.ts`, `confirmedBatch.ts`, `databaseUrl`). Dev has real Entra sign-in and a database no test may reach.

| Run                                                                                                                  | Where                                                       | Covers                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/e2e/deployed/journeys.deployed.spec.ts` (config `playwright.deployed.config.ts`)                              | Dev, real Entra, browser only                               | J0 sign-in and sign-out; every J1 to J4 recruiter screen the seeded workspace has (jobs, rubric, inbox, ranking, evidence, a candidate profile, interviews, decision packs, candidates, talent pool, value dashboard) reachable, axe light and dark, serious and critical violations fail |
| `pilot-journey.spec.ts`, `pilot-fresh-job.spec.ts`, `pilot-a11y.spec.ts`, `record-decisions.spec.ts`, `desk.spec.ts` | CI only (harness database, `pilot-mode` and gallery shards) | The write path: create a job, approve its rubric, CVs, ranking, Compare, scorecard, decision pack, record a decision; they write rows through module contracts because the harness has no Blob storage or worker                                                                          |
| the rest of `tests/e2e/src` (about 100 specs: mocked sign-in, seeded cast of `seed.ts`)                              | CI only                                                     | Per-screen behaviour; each needs the harness seed                                                                                                                                                                                                                                         |

The write path on dev itself (create a job, approve, interview, decide, record a hire) is the ticket's first scenario, done by hand by the pilot team and recorded in the ticket; the Playwright run does not drive it, because it would leave synthetic rows on a shared database and AI calls that cost budget.

## Run it

You need the dev web app's URL (the `deploy-dev` run's smoke test prints it) and one synthetic recruiter account in dev's Entra tenant that is a member of the seeded workspace.

1. **In GitHub (owner):** in the environment `dev`, add the secrets `E2E_RECRUITER_EMAIL` and `E2E_RECRUITER_PASSWORD`. The password page is the tenant's, so the account must use email and password ([recruiter-sign-in.md](recruiter-sign-in.md)); create it in the portal or through Graph, never reuse a person's account, and never put either value in the repository.
2. Actions > **dev-journeys** > Run workflow, with the dev web app URL. The run takes a few minutes.
3. The recorded run is the artifact **dev-journeys-report** on that run (kept 90 days): `playwright-report/index.html` (open it with `pnpm exec playwright show-report`) and a trace and screenshot for every step. Link the run in the ticket.

From a machine instead: `E2E_BASE_URL=https://<web fqdn> E2E_RECRUITER_EMAIL=... E2E_RECRUITER_PASSWORD=... pnpm --filter @credalent/tests-e2e e2e:deployed` (after `playwright install chromium`); the report is `tests/e2e/playwright-report`.

## Known limits

- The Microsoft sign-in page is driven by role and label (email, Next, password, Sign in, "Stay signed in?") and has not met the live tenant yet. If the first run fails at sign-in, fix `signInWithEntra` in the spec; the rest does not depend on it.
- The spec fails, by design, if the workspace has no job, candidate or interview: seed dev first (`tools/seed`, run by the owner as in the dev-seed runbook).
- Entra's smart lockout can lock the account after repeated wrong passwords; use a dedicated account.
