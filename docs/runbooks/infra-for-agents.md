# Infrastructure for agents: what you may do, what you never do

AIV-P1-130. For every AI agent (and any contributor who is not the owner) working on `infra/`, `.github/workflows/` or anything that touches Azure, Entra or GitHub settings. The short version: **agents change files and prove them in CI; the owner changes the cloud.** Rules this page rests on: AGENTS.md 1.10 and 1.11, CLAUDE.md rules 5 and 7, [ADR-017](../adr/ADR-017-environments-and-telemetry.md).

## What agents may do

All of it on a branch, through a pull request, from a ticket.

- **Write and lint Bicep** in `infra/` (`main.bicep`, `modules/`, the `*.bicepparam` files). CI builds and lints it on every pull request (`pr.yml`, step `bicep`: `az bicep build`, `az bicep lint`, `az bicep build-params` for each parameter file), and any linter warning fails. These commands compile files; they sign in to nothing and change nothing, so run them locally too if the Azure CLI is installed.
- **Write workflows** in `.github/workflows/` and **scripts** in `infra/scripts/`, with their tests. The node tests there (`node --test 'infra/scripts/*.test.mjs'`) guard the region, the pilot's settings, the workflows, the monitoring queries and the environment files; add to them when you add a rule. Every action stays pinned to a commit SHA, because the deploy jobs can mint Azure tokens.
- **Keep the documents in step in the same pull request:** [`infra/README.md`](../../infra/README.md), the files in [`infra/env/`](../../infra/env/dev.env.example) when an app setting is added or removed (`infra/scripts/env-files.test.mjs` fails otherwise), and the runbook the change belongs to.
- **Describe a what-if.** Say in the pull request what the owner's `az deployment group what-if` should show for each environment: which resources are created, changed or left alone, which settings appear on which app, which Key Vault secret must exist before the apply, and what would be a surprise. You describe it from the Bicep; the owner runs it and compares.
- **Start `release`** (`gh workflow run release --ref main`, with `-f promote=true` to promote to test) only on the owner's explicit word, and confirm its smoke-test step ([release](release.md), CLAUDE.md rule 5).
- **Read** what CI and the workflows publish: run logs and summaries, the artifacts, the issues the workflows open.

## What agents never do

- **Never apply infrastructure.** No `az deployment … create`, in any environment, for any reason, however small the change.
- **Never write Key Vault.** No `az keyvault secret set`, no reading a secret's value into a file, a log, an issue or a chat.
- **Never change Entra.** No tenant setting, app registration, redirect URI, client secret, user flow, user or role assignment.
- **Never run an `az` command that writes.** That covers `create`, `update`, `set`, `delete`, `start`, `restart`, `assign`, `remove`, `enable`, `disable`, `az containerapp exec` and `az rest` with anything but GET, and the scripts that wrap them (`infra/scripts/bootstrap-db.sh`, `infra/scripts/run-job.sh`). If you are not sure a command only reads, treat it as a write.
- **Never touch anything named pilot or prod.** No Azure resource in `rg-credalent-pilot`, no GitHub environment `pilot`, no start or approval of `deploy-pilot`, no query against pilot data. The pilot holds real candidate data. You may change `infra/pilot.bicepparam`, `deploy-pilot.yml` and the pilot runbook as files in a pull request; you never run them.
- **Never delete anything in the legacy dev resource group** (CLAUDE.md), and never follow [the legacy retirement runbook](retire-legacy-dev.md) yourself: every step of it is the owner's.
- **Never change GitHub settings:** environments, their variables, secrets and reviewers, rulesets, branch protection, package visibility. Never use the admin bypass to merge.
- **Never put a value in the repository:** no secret, subscription or tenant id, address of a real person, or real name, in a file, a commit message, an issue or a pull request. Files hold names (AGENTS.md 1.11); values live in Key Vault or the owner's shell.
- **Never copy real personal data out of dev** (AGENTS.md 1.1), and never weaken a guard to get a deploy green (AGENTS.md 2.7).

If a task seems to need one of these, stop and hand it to the owner as below. Being signed in to Azure on the machine you run on changes nothing: the rule is about who decides, not who can.

## Handing an owner checklist over

When your change needs the cloud to change (a new secret, a parameter, an apply, an Entra or GitHub setting), the pull request is not finished until the owner can do their part from a list, without asking you anything.

1. **Write the steps where they will be kept:** in the runbook the change belongs to (or `infra/README.md`), as a numbered section headed for the owner, in the order they must be done. [Applying the authentication hardening](apply-auth-hardening.md) and the "Owner steps, in order" of [the pilot environment](pilot-environment.md) are the pattern.
2. **Each step has:** the exact command, with `<placeholders>` for every value and a note of where the owner gets each one; which environment it is for (dev, test, pilot) and in which order; what the owner should see when it worked; and what to do if it did not.
3. **Say what must come first.** A Key Vault reference to a missing secret fails the apply or the new revision, so name every secret that must exist before it. Say whether the change is safe to apply before or after the code that reads it is deployed.
4. **Say what you could not check.** Bicep that builds and lints has not been applied. List what only the apply will prove, and what the what-if should show.
5. **Link the steps from the pull request body and the ticket,** add the `needs-owner` label to the ticket, and leave the ticket open: a scenario that waits on the owner is not met yet (CLAUDE.md rule 5). After the owner reports the result, record it on the ticket.

Never ask the owner to paste a secret, an id or an address into a chat, an issue or a pull request so that you can finish the step yourself.

## Where things are

| Need                                                    | Look in                                         |
| ------------------------------------------------------- | ----------------------------------------------- |
| What each environment is, who deploys, how to reach it  | [environments](environments.md)                 |
| The resources, tags, cost, apply and database roles     | [`infra/README.md`](../../infra/README.md)      |
| The settings each app reads, and where values come from | [`infra/env/`](../../infra/env/dev.env.example) |
| Stages, promotion, rollback, a red stage                | [release](release.md)                           |
| Alerts and dashboards                                   | [monitoring](monitoring.md)                     |
| The pilot                                               | [pilot environment](pilot-environment.md)       |
| Working beside other agents                             | [parallel agents](parallel-agents.md)           |
