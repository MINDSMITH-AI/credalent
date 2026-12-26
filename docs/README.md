# Credalent documentation

| Folder                                 | What is in it                                                                             |
| -------------------------------------- | ----------------------------------------------------------------------------------------- |
| [`00-product/`](00-product/)           | Synthetic personas and demo cast                                                          |
| [`01-design/`](01-design/)             | User journeys J0–J7 and the screen map to the design canvas                               |
| [`02-architecture/`](02-architecture/) | Modules, their schemas and how they talk                                                  |
| [`adr/`](adr/)                         | Architecture decision records                                                             |
| [`runbooks/`](runbooks/)               | Working practice and local setup; [GitHub security settings](runbooks/github-security.md) |

Rules live in [`../AGENTS.md`](../AGENTS.md); product in [`../PRODUCT.md`](../PRODUCT.md); design system in [`../DESIGN.md`](../DESIGN.md).

## Decisions

| ADR                                                                         | Decision                                                                                                                                                                                            |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [ADR-001](adr/ADR-001-technology-stack.md)                                  | TypeScript end to end on Azure: Next.js 16, Node worker, PostgreSQL, Azure AI Foundry                                                                                                               |
| [ADR-002](adr/ADR-002-repository-layout.md)                                 | Monorepo layout and modular monolith in TypeScript                                                                                                                                                  |
| [ADR-003](adr/ADR-003-frontend-feature-layers.md)                           | Front-end feature layers on the Next.js App Router                                                                                                                                                  |
| [ADR-004](adr/ADR-004-database-and-migrations.md)                           | PostgreSQL, Drizzle ORM, Drizzle Kit migrations, one schema per module                                                                                                                              |
| [ADR-005](adr/ADR-005-workspace-tenancy.md)                                 | Workspace tenancy: repository filter and row-level security                                                                                                                                         |
| [ADR-006](adr/ADR-006-ai-on-azure-foundry.md)                               | AI on Azure AI Foundry: structured output, citations, human decides, eval set                                                                                                                       |
| [ADR-007](adr/ADR-007-lint-format-and-hooks.md)                             | oxlint, Prettier, lefthook and ticket keys in commits                                                                                                                                               |
| [ADR-008](adr/ADR-008-dev-environment-shares-medvya-dev.md)                 | Dev environment shares Medvya dev in Central India (superseded by ADR-017; amended 10 Dec 2026: dev may hold real data)                                                                             |
| [ADR-009](adr/ADR-009-identity-and-account-model.md)                        | One External ID tenant for everyone, solo recruiters, agency clients with job-scoped access, one login kept apart, pricing later                                                                    |
| [ADR-011](adr/ADR-011-dev-ai-in-uae-north-global.md)                        | Dev AI in UAE North; `gpt-main` on Global Standard as a dev-only exception to in-region inference                                                                                                   |
| [ADR-012](adr/ADR-012-operator-console.md)                                  | The operator console: operators from configuration, fails closed, never bypasses RLS, platform audit log                                                                                            |
| [ADR-013](adr/ADR-013-catalogue-in-the-database.md)                         | The catalogue in the database: drafts, immutable published versions, eval gate, audit on publish, regions open worldwide                                                                            |
| [ADR-014](adr/ADR-014-recruiters-approve-rubrics.md)                        | Recruiters approve their jobs' rubrics; the hiring owner's sign-off is optional and only on the recruiter's choice                                                                                  |
| [ADR-015](adr/ADR-015-python-ai-service.md)                                 | A Python AI service behind `@credalent/ai` (prompting only; redaction, budget and citations stay in TypeScript); worker moves to `apps/backend/worker`; the AI service is `apps/backend/ai-service` |
| [ADR-016](adr/ADR-016-workspace-branding.md)                                | Workspace branding: four accent tokens tested for contrast, the logo through `@credalent/files`, "Powered by Credalent" always; senders, sending domains and custom domains wait on owner decisions |
| [ADR-019](adr/ADR-019-interview-calls-in-the-customers-meeting-software.md) | Interview calls run in the customer's own meeting software; Credalent embeds no video                                                                                                               |
| [ADR-020](adr/ADR-020-create-teams-meetings-with-delegated-graph.md)        | Create Teams meetings through a recruiter's own delegated Microsoft Graph connection; off until the app registration exists                                                                         |
| [ADR-021](adr/ADR-021-recruiter-chosen-chatgpt-and-claude.md)               | Recruiter-chosen ChatGPT and Claude connector: what may leave UAE North, off by default, a person confirms every change                                                                             |
| [ADR-022](adr/ADR-022-team-inbox-mail-outside-workspaces.md)                | Credalent's own team-inbox mail in a reserved tenant, unchanged RLS, five requests an hour per address                                                                                              |
| [ADR-023](adr/ADR-023-plan-features-gate-the-app.md)                        | How plan features gate the app: pilot grants all, unknown keys fail closed, a quota never touches a candidate                                                                                       |
| [ADR-027](adr/ADR-027-skills-and-evidence-intelligence.md)                  | Skills and evidence intelligence: versioned skills, the workspace library, two scores never combined, the code reading off by default                                                               |

A new decision gets the next number, `Status: Proposed`, and is accepted in the PR that implements it.
