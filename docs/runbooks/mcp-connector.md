# ChatGPT and Claude connector: the directory review demo

AIV-P1-241 (#903). The rules for what the connector returns are in [ADR-021](../adr/ADR-021-recruiter-chosen-chatgpt-and-claude.md). The public policy is `/privacy`, section "When a recruiter uses ChatGPT or Claude" (the owner approves its text).

## The demo workspace

`pnpm db:seed` with `SEED_REVIEWER_EMAIL` set also writes **"Credalent Demo"**: the connector on, one approved job (Senior AI Engineer), four assessed synthetic candidates, a decision pack, one interview 14 days out, and the reviewer as a **recruiter** (not an admin, so no second factor and no admin settings). Everyone in it is from [personas.md](../00-product/personas.md) with an `@example.com` address. Its job is also listed on that environment's public `/jobs`, as every approved job is.

Without `SEED_REVIEWER_EMAIL` the seed neither creates nor touches it, so the release's reseed of test leaves it and its reviewer as they are. With it, `--reset` purges and reseeds it too: that moves the interview to 14 days from the run, and the reviewer connects their assistant again.

## The reviewer account (owner)

1. Choose an `@example.com` address for it, for example `riley.reviewer@example.com`. The seed refuses any other domain.
2. In the environment's External ID tenant, create that user with email and password (portal or Graph, no self sign-up: the address receives no mail). Check that the tenant asks this account for no second factor.
3. Keep the password in the environment's Key Vault (for example the secret `directory-reviewer-password`) and in the directory's submission form, **nowhere else**: not the repository, an issue or a PR. The seed never reads or takes a password.
4. Seed, with `SEED_REVIEWER_EMAIL=<address>` set for that run only, as for `SEED_ADMIN_EMAILS` ([infra/README.md](../../infra/README.md), step 6; on test, the execution template of [the seed job](pilot-gate-run.md#test-environment-the-seeded-suite-and-the-nightly-journey-aiv-p1-123)).
5. Sign in as the reviewer once and check that the workspace is "Credalent Demo".

The job on test runs `cli.ts --reset`, which also wipes "Meridian Talent" and its memberships. So a by-hand run there puts `SEED_ADMIN_EMAILS` (the e2e recruiter's address and the team's, as the release does) in the same execution template as `SEED_REVIEWER_EMAIL`; without it those accounts stay out of "Meridian Talent" until the next promotion.
