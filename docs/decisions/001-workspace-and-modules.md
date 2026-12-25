# 001. Workspace and module structure

- Date: 2026-12-25
- Status: accepted
- Approved by: owner

## Context

The project needs a pnpm workspace with shared types and schemas, and a structure that grows module by module.

## Options

A separate `db` package, a `domain` package for rules, and a standalone simulator app were proposed. The owner chose fewer packages.

## Decision

- `apps/api`: Hono server. The database and business rules live here.
- `apps/client`: React app, including the ERP and IoT simulators.
- `packages/shared`: types and Zod schemas only. No other packages.
- Both apps use a feature-based modular architecture, shown in [architecture.md](../architecture.md#workspace-layout).
- Files in `apps/api/src/modules/<feature>/`:

  | File | Holds |
  | --- | --- |
  | `<feature>.routes.ts` | Hono routes |
  | `<feature>.service.ts` | Transactions and the steps of each operation |
  | `<feature>.repository.ts` | Database queries |
  | `<feature>.rules.ts` | Pure safety rules, testable without a database |
  | `<feature>.schema.ts` | Drizzle tables |
  | `<feature>.types.ts`, `index.ts` | Types and the module's public exports |

  Request and response validation (Zod) lives in `packages/shared`. A module has only the files it needs.
- No authentication files. The auth, users, products, and orders entries in the owner's example showed structure only.

## Consequences

- Safety rules are pure functions in `.rules.ts`, tested without a server or database.
- A browser limits simultaneous requests, so client-side surges are not fully concurrent. Server tests must prove there is no overselling.
- Simulators run only while the console is open. With it closed, devices go silent and BR-19 warnings appear.
