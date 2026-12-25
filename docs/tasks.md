# Tasks

## Now

- [ ] Owner says development starts.

## Phase 1: [Foundation](specs/001-foundation.md)

- [ ] 1.1 pnpm workspace, strict TypeScript, Biome, Vitest; `pnpm lint`, `typecheck`, `test`; list commands in AGENTS.md.
- [ ] 1.2 `packages/shared` with the health response schema.
- [ ] 1.3 API: environment validation, logger, error handling, `GET /api/health`, with tests.
- [ ] 1.4 Database: Drizzle, migration and seed steps, `cargo` and `cargo_test`, health tests against PostgreSQL.
- [ ] 1.5 Client: shadcn/ui, TanStack Router and Query, Hono RPC client, health on the home page.
- [ ] 1.6 Docker Compose one-command start, `.env.example`, check every acceptance criterion from a fresh clone.

## Done

- [x] Set up the AI workflow documents.
- [x] Record the business context as requirements and open questions.
- [x] Draft the implementation plan.
- [x] Interview the owner and record the decisions.
- [x] Owner approves the implementation plan.
- [x] Owner approves the phase 1 spec.
