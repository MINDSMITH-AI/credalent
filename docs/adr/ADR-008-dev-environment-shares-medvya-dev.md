# ADR-008: Dev environment shares Medvya dev in Central India

- **Status:** Superseded by [ADR-017](ADR-017-environments-and-telemetry.md), 29 Nov 2026 (accepted 18 Nov 2026)
- **Ticket:** AIV-P0-003 (epic AIV-P0-E02)

## Context

AGENTS.md 1.10 and ADR-001 put every Credalent resource in UAE North. Epic AIV-P0-E02 asked for a full dev environment there: its own resource group, PostgreSQL server, VNet, Container Apps environment, registry, Front Door, Log Analytics and Key Vault. Before any pilot that costs tens of dollars a month for an environment that holds no real data.

The owner already runs Medvya's dev environment in subscription "Subscription 1", resource group `rg-medvya-dev-in`, Central India: a Burstable B1ms PostgreSQL 16 server with private access only and Entra authentication only, a VNet, an internal Container Apps environment and a Log Analytics workspace. The owner's dev cost rule (18 Nov 2026) is free or cheapest dev tiers and minimal resources.

## Decision

Credalent's **dev** environment shares Medvya's dev environment in Central India. Credalent creates only what it must own and references the rest with Bicep `existing` (`infra/`, `infra/README.md`).

1. **Synthetic data only.** Dev holds the synthetic cast from `docs/00-product/personas.md` and nothing else (AGENTS.md 1.1). No real candidate, recruiter or client data ever reaches dev, so data residency is not engaged. _(Amended 10 Dec 2026: see the last section.)_
2. **Pilot and production are in UAE North.** Each gets its own resource group, PostgreSQL server, network, Key Vault and identities there, as AGENTS.md 1.10 requires (launch epic AIV-P5-E03, #34). Nothing in dev is promoted or replicated to them.
3. **Medvya and Credalent stay isolated:**
   - **Database:** a separate `aivera` database on the shared server; `CONNECT` on it is revoked from `PUBLIC`.
   - **Roles:** Credalent's own Entra-mapped roles `aivera_migrator` and `aivera_app`. Credalent grants them nothing on any Medvya database or role, and neither is a server Entra admin. They do inherit what Medvya's databases grant to `PUBLIC`: by PostgreSQL default that includes `CONNECT` on `medvya` (and `postgres`). Revoking `CONNECT` on `medvya` from `PUBLIC` (and granting it to Medvya's own roles) is an owner and Medvya action; `infra/scripts/bootstrap-db.sh` prints which databases the Credalent roles can reach so the owner can check.
   - **Identity:** Credalent's own managed identities (`id-aivera-dev`, `id-aivera-cicd-dev`). They hold roles on Credalent's resources only, never on the resource group or on a Medvya resource; the deploy role's environment join is on Credalent's own `cae-aivera-dev`.
   - **Secrets:** Credalent's own Key Vault. Credalent's identities cannot read Medvya's vaults, and Medvya's cannot read Credalent's.
   - **No cross-database access:** no `dblink`, `postgres_fdw` or shared schemas. Shared server parameters (such as `azure.extensions`) are changed only with Medvya's agreement, and the change is recorded in the Credalent ticket that needs it.

## Consequences

- Dev costs about $0–1 a month above what Medvya already pays (estimate in `infra/README.md`).
- Dev runs PostgreSQL 16 while ADR-001 names 17. Dev migrations must stay PostgreSQL 16-compatible; pilot and production use 17.
- pgvector is not in the shared server's `azure.extensions` allow-list. AIV-P0-030 adds `VECTOR` to it (owner apply, agreed with Medvya) before the first embedding migration.
- Medvya's Container Apps environment is internal (VNet only). So that dev has a public URL, Credalent runs its own external, consumption-only environment `cae-aivera-dev` (free) on a new subnet `snet-aivera-dev` (10.20.5.0/27) of Medvya's VNet (owner decision, 18 Nov 2026). The subnet is the only thing Credalent adds inside a Medvya resource: it is declared as its own child resource, so the VNet's address space, DNS and Medvya's subnets are never redeclared or changed. The VNet-linked private DNS zone gives the new subnet private access to PostgreSQL. Front Door, a custom domain and portfolio subdomains still come with the launch epic.
- Logs and Application Insights data land in Medvya's Log Analytics workspace, which has a shared 1 GB/day ingestion cap: noisy Credalent logging can stop Medvya's logs for the rest of the day, and the reverse.
- A Medvya incident (server restart, quota, a full log cap) can take Credalent dev down too. That is acceptable for dev and never acceptable for pilot or production.
- Revisit this decision when Credalent holds any real data: that is the pilot, which is in UAE North.

## Amended 10 Dec 2026 (AIV-P1-460, owner decision)

The owner decided on 10 Dec 2026: "It's a real GitHub, and as owner of this platform, I have added this, and it's fine. If required, we should update the doc file that dev can now have real audience plus synthetic or real candidates, real resumes." This amends point 1 above; the rest of this record stays as written.

- **Where dev runs now.** [ADR-017](ADR-017-environments-and-telemetry.md) superseded the location: dev and test run in Credalent's own `rg-credalent-nonprod` in UAE North, not in Medvya dev in Central India. Point 1 is the only part of this ADR that still describes dev, and this section replaces it.
- **What dev may hold.** The dev environment (its database, Blob and queues) may hold real candidates, CVs and repositories that the owner or workspace members add, next to the synthetic cast. The repository does not change: code, tests, fixtures, logs, screenshots, CI output, issues, PR text and AI evaluation sets never carry a real person's data (AGENTS.md 1.1). Test and demo stay synthetic; the pilot and production are unchanged.
- **Real employees too (owner, 16 Dec 2026).** Dev may also hold real employees: workspace members, recruiters, hiring owners, interviewers and operators, with their names and work emails, next to real candidates. The same limits apply: nothing of theirs reaches the repository, issues, PR text, logs, telemetry or eval sets, and test, demo, pilot and production are unchanged.
- **Privacy rules apply to real data on dev.** AGENTS.md 1.2 holds in full: no personal data (candidates or employees) in logs, telemetry, URLs, error messages or exception text, and the telemetry allowlist is not weakened.
- **Deletion.** Deletion requests (AGENTS.md 1.9) apply to real people on dev. The owner runbook step is in [`operator-console.md`](../runbooks/operator-console.md#deleting-a-real-persons-data-on-dev-owner).
- **Agents.** Agents and contributors never copy real personal data from dev into the repository, issues, PR text, fixtures, eval sets, screenshots or chat output beyond what the task strictly needs; a bug found on real data is reproduced with the synthetic cast.
- **AI inference.** Dev's `gpt-main` runs on Global Standard and may infer outside UAE North, so real CVs on dev are processed there. **Accepted by the owner, 10 Dec 2026**: see [ADR-011](ADR-011-dev-ai-in-uae-north-global.md).
