# ADR-003: Front-end feature layers on the Next.js App Router

- **Status:** Accepted, 18 Nov 2026
- **Ticket:** AIV-P0-001

## Context

The Medvya front end (a React SPA) used four lint-enforced layers per feature (domain, services, hooks, components) with controller hooks. Credalent uses the Next.js App Router, where pages can be Server Components that load data on the server. The layering must survive that without mixing data access into presentational code.

## Decision

```
src/app/                         routes, layouts, loading/error files; composition only
src/features/<feature>/domain/   pure TS: types, rules, zod schemas, table columns
src/features/<feature>/services/ I/O only: server actions ("use server"), route-handler calls, storage, browser APIs
src/features/<feature>/hooks/    client controller hooks useXxxController(): state, RHF + Zod, calls to services → view model + handlers
src/features/<feature>/components/ presentational .tsx: props in, events out
src/features/<feature>/index.ts  the feature's public API for other features
```

1. **Server-rendered pages**: a page in `app/` resolves the session and workspace, calls module contracts through the app's composition root (`src/server/composition.ts`), and renders a feature component with plain, serialisable props. No data access inside `components/`.
2. **Interactive parts**: a client component in `app/` (or a small client wrapper) calls `useXxxController()` and spreads the view model into the presentational component. Controllers take the server-loaded data as arguments; their state holds what the person is doing (drafts, selection, open dialogs) and, where a screen needs it, what a server action returned, for as long as the screen is mounted.
3. **Server actions** live in `services/` of the feature that owns them, validate input with the feature's zod schema, check authorisation, and call module contracts. They return plain data or a typed error.

### What each layer may import (oxlint, per glob, from the shared base config)

| Layer          | May                                                        | Must not                                                                          |
| -------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `domain/`      | types, pure functions, zod                                 | React, Next, `@credalent/ui`, services, hooks, components, fetch, window, storage |
| `services/`    | server-only module contracts, fetch, storage, browser APIs | React, `@credalent/ui`, hooks, components                                         |
| `hooks/`       | React, RHF, services, domain                               | components, `@credalent/ui`, `@tanstack/*`, raw fetch or storage                  |
| `components/`  | `@credalent/ui`, rendering, i18n, local UI state           | services, hooks, `@tanstack/*`, fetch, any storage API; non-`.tsx` files          |
| other features | `../<other>/index.ts` or `../<other>/domain/*`             | another feature's hooks, services or components                                   |
| `app/`         | wiring, providers, composition root                        | business rules                                                                    |

4. Server state stays on the server (amended 24 Dec 2026, AIV-P1-731: the first text named TanStack Query, which was never installed). A Server Component loads it; a server action changes it; the open page reads it again through `revalidatePath` in the action or `router.refresh()` in the controller (one of them, not both). No cache of server data is shared across screens or kept in the browser: a controller may hold what a server action returned while its screen is mounted, and nothing outlives the screen, so a workspace switch or sign-out leaves nothing stale. A client cache (TanStack Query, SWR, a store) needs a new ADR that says how it is cleared on both. Forms: one Zod schema checks the input in the browser and in the server action; React Hook Form where a form needs client-side field state, a native `<form>` with `useActionState` or a controller-held values object otherwise (AGENTS.md section 4, AIV-P1-736). No other state library without an ADR.
5. All user-facing text comes from `@credalent/i18n`; `react/jsx-no-literals` is on across `apps/web` and `packages/ui` outside test files, for JSX text and for `aria-label`, `title` and `placeholder`.

## Consequences

- Domain and services test without React; controllers test with `renderHook`; components test with plain props and axe.
- Every data read and write is in a small `services/` surface, which keeps security review findable.
- Server Components reduce client JavaScript without breaking the layer rules.
