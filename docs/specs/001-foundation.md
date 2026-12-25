# 001. Foundation

- Status: implemented
- Requirements: R-11, R-14 (groundwork for R-13 and all later phases)
- Approved by / date: owner, 2026-12-25

## Goal

A running, empty skeleton of the whole system that later phases add modules to.

## Scope

In:
- pnpm workspace: `apps/api`, `apps/client`, `packages/shared`.
- Strict TypeScript, Biome, Vitest.
- Hono API with a health endpoint and central error handling.
- React + Vite console shell with shadcn/ui, TanStack Router, TanStack Query, and a Hono RPC client.
- PostgreSQL with Drizzle, a migration step, a seed step, and a separate test database.
- Docker Compose that starts everything with one command.

Out:
- Any business tables, rules, or seed data (phase 2 onward).
- SSE (phase 2), simulators (phases 3 and 4), Ollama (phase 6).
- Authentication.

## Behaviour

- `docker compose up` starts PostgreSQL, runs migrations, then the seed, then starts the API and client (R-11).
- If migration or seed fails, the API does not start.
- The seed step runs but inserts nothing yet. It must be safe to run on every start.
- The console's home page shows whether the API and database are healthy.
- Files follow [decision 001](../decisions/001-workspace-and-modules.md).

## Data

No business tables. The first ones arrive in phase 2.

## API and events

`GET /api/health` in `modules/health/`. Its response schema lives in `packages/shared`.

| Case | Status | Body |
| --- | --- | --- |
| Database reachable | 200 | `{ "status": "ok", "database": "up" }` |
| Database unreachable | 503 | `{ "status": "error", "database": "down" }` |

## Failure cases

- Missing or invalid environment variable: the API stops at startup and names the variable.
- Unhandled error in a request: logged, and a 500 returned without internal details.
- API unreachable from the console: the home page says so.

## Technical proposals (approved together with this spec)

| Area | Proposal |
| --- | --- |
| Versions | Node 24, pnpm 11 (both as installed here), PostgreSQL 18 |
| Ports | Client 5173, API 3000, PostgreSQL 5432, changeable in `.env` |
| Client in Docker | Vite dev server, forwarding `/api` to the API, so no CORS setup |
| Code changes | Source folders mounted into containers, so edits reload |
| Environment | Validated with Zod in `config/env.ts`; `.env.example` provided; defaults let Compose start without a `.env` |
| Logging | Small wrapper over `console` in `lib/logger.ts`, no logging library |
| Database names | `cargo` and `cargo_test` |

## Acceptance criteria

- [x] Given a fresh clone, when `docker compose up` is run, then database, migrations, seed, API, and client start with no other steps.
- [x] Given the system is running, when the console is opened, then it shows API and database as healthy. **No longer true as of phase 2's T11** (2026-12-26): the frontend health-check page was removed from the console at the owner's request; `GET /api/health` itself is unchanged. See [docs/specs/002-trucks-hubs-audit.md](002-trucks-hubs-audit.md) and `git-log.md`'s T11 entry.
- [x] Given PostgreSQL is stopped, when `/api/health` is called, then it returns 503 with `database: "down"`.
- [x] Given the system was already started once, when it is started again, then migration and seed succeed without errors.
- [x] Given the Compose database is running, when `pnpm test` is run, then tests use `cargo_test` and pass.
- [x] `pnpm lint` and `pnpm typecheck` pass.

## Open questions

None.
