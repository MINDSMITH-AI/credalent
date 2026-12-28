# ADR-002: Repository layout and modular monolith in TypeScript

- **Status:** Accepted, 18 Nov 2026
- **Ticket:** AIV-P0-001
- **Amended by:** [ADR-015](ADR-015-python-ai-service.md): the worker moved to `apps/backend/worker` and a Python AI service (`apps/backend/ai-service`, AIV-P2-068) joins the back-end apps; AIV-P1-406 (15 Dec 2026): point 2's deletion participants are built (point 8)

## Context

The Medvya blueprint (a .NET modular monolith with DDD module boundaries, a feature-layered React front end, and test-enforced rules) kept a large codebase clean. Its own review found nine things to fix on day one in a new app: cross-feature imports were not lint-guarded, plain TypeScript hid in `components/`, screens and controllers grew too large, the API client was only half adopted, routes were written by hand twice, use cases sat in Infrastructure, there were no Contracts projects, docs drifted, and lint config was copied per app. This ADR carries the blueprint over to TypeScript and fixes those from the start.

## Decision

```
apps/web/                 Next.js app: marketing, recruiter app, candidate site, portal, client view
  src/app/                routing and composition only
  src/features/<f>/{domain,services,hooks,components}
apps/backend/worker/      queue consumers and scheduled jobs; composition only (moved from apps/worker, ADR-015)
modules/<m>/              one bounded context, package @credalent/<m>, one PostgreSQL schema
  src/domain/             entities, value objects, invariants; pure
  src/application/        use cases over narrow ports
  src/contracts/          the ONLY public surface: interfaces, zod DTOs, versioned events
  src/infrastructure/     Drizzle schema, migrations, repositories, adapters
  src/composition.ts      builds the module (apps, tools/seed, tests)
packages/config/          shared tsconfig, oxlint and Vitest base configs
packages/tokens/          Case file tokens.json -> CSS variables
packages/ui/              design system (shadcn/ui + Radix + Tailwind 4) and its gallery
packages/i18n/            messages and formatting
packages/db/              PostgreSQL client, workspace-scoped transactions, migration runner
tests/architecture/       boundary rules     tests/integration/  Testcontainers PostgreSQL
tests/e2e/                Playwright journeys J0–J7
tools/                    repo checks        infra/  Bicep        docs/  product, design, architecture, ADRs, runbooks
```

1. **Module boundary.** A module's `package.json` `exports` exposes `"."` → `src/contracts/index.ts` and `"./composition"` → `src/composition.ts`, nothing else, so a deep import does not resolve. The architecture test additionally fails on relative imports that cross a module folder, on a module importing `/composition`, on a package importing an app, and on the forbidden pairs in [`modules.md`](../02-architecture/modules.md) (fixes blueprint items 7 and 6: Contracts exist from day one; use cases live in `application/`, Drizzle in `infrastructure/`).
2. **Cross-module talk**, in order of preference: call the other module's contract interface; publish or consume a versioned event through the outbox (payloads carry opaque ids); a participant interface for cross-cutting flows (merge, deletion), where each module touches only its own tables.
3. **Front-end feature boundaries** are lint-enforced, including between features (blueprint items 1 and 2): see ADR-003.
4. **Navigation map is the route source.** One `navigation.ts` in the shell feature lists screen → path → required capability → flag; sidebar and guards read it (blueprint item 5). Next.js file routes stay the router; a test fails when a map entry has no route or a route under `/app` has no map entry.
5. **One shared base config** in `packages/config` that every package extends (blueprint item 9).
6. **Docs that can drift are checked** (blueprint item 8): relative links are checked in CI; the README structure table and `modules.md` are updated by the ticket that creates a folder; an ERD generated from the Drizzle schemas lands with the first module.
7. **No empty scaffolding.** A folder is created by the ticket that builds it.
8. **Erasure participants (AIV-P1-406).** Every module that stores a person or candidate id exports, from its composition, a `personErasure` participant (`ErasureParticipant` in `@credalent/db/consumer`): `erase(tx, workspaceId, personId)` deletes its own rows about the person in the job's transaction and returns row counts. A person approves a deletion request (`approveErasure` in the candidates module, audited `candidate.erasure_approved`), which writes `PersonErasureRequested.v1` (request, person and workspace ids only). The worker registers every participant in one list (`apps/backend/worker/src/erasure.ts`); each runs as its own handler of that event with its own inbox row, so a failed participant is retried alone, skips a request it already reported (idempotent on the request), records its counts in `candidates.erasure_progress`, emits `PersonErased.v1` and audits `candidate.erased` last; the request is Done when every registered participant has reported. A participant whose input comes from another's rows waits for it (`after`: intake and evidence wait for `files`, whose file list they give). The audit module's participant deletes the person's note text ([ADR-025](ADR-025-audit-notes-and-erasure.md)); its entries stay. The architecture test `tests/architecture/src/erasure.test.ts` fails, naming the module, when a module's schema has a `person_id` or `candidate_id` column and it neither registers a participant nor has an exemption with its reason in that file (today: `candidate-accounts`, the candidate's own account, withdrawn by the candidate site, #162; `insights`, opaque ids and counts for the metrics history). A request names every record of the person when approved (`person_ids`: the asked record, the record its merges lead to and every record merged into that one), and each participant runs once per record. shortcut: a participant that still fails after 10 deliveries dead-letters the message and leaves the request `erasing`; until the operator queue (AIV-P1-404, #2071) offers a re-drive, an operator moves the message back from the dead-letter queue (Service Bus Explorer, "Re-send") once the cause is fixed: the participants that reported skip it. shortcut: per module, not per table: tables without a person column that quote a person (`assistant.turn`, `assistant.proposal`, `intake.sheet_imports.rows`) are not erased yet, listed in the architecture test.

## Consequences

- Boundaries are enforced twice (package exports and the architecture test), so parallel agents cannot quietly couple modules.
- With TypeScript end to end, types flow from module contracts to the UI; the blueprint's generated OpenAPI client (item 4) is replaced by shared zod contracts. If a public API is added later, it gets an OpenAPI document generated from those schemas.
- Soft size budget (~200 lines per component or controller) is checked in review, not lint.
