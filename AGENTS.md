# AGENTS.md

Rules for any AI agent working in this repository. This is the single source of truth for how to work here.

## Project

Real-time B2B Cold-Chain Cargo Capacity & Emergency Re-allocation Platform.

**Current phase: plan approved, phase 1 (foundation) built. Each new phase needs an approved spec before code.**

## Rule 1: never assume

Do not invent business rules, domain behaviour, or decisions. This covers, for example, statuses and their transitions, limits, thresholds, timings, priorities, pricing, roles, permissions, and failure handling.

- A requirement exists only if the owner stated or approved it and it is written in [docs/requirements.md](docs/requirements.md).
- If something is missing or ambiguous, ask. Record it in [docs/open-questions.md](docs/open-questions.md) and do not build the affected part until it is answered.
- "Industry standard" is not approval. You may suggest options, clearly labelled as suggestions.
- No placeholder business values in code, schemas, seeds, simulators, or tests. Test data must follow written requirements.
- Technical choices not listed below (libraries, folder layout, patterns) are proposed to the owner and recorded in [docs/decisions/](docs/decisions/) once approved.

## Read before working

| File | Holds |
| --- | --- |
| [docs/requirements.md](docs/requirements.md) | What to build |
| [docs/open-questions.md](docs/open-questions.md) | What is not yet decided |
| [docs/implementation-plan.md](docs/implementation-plan.md) | Phases and technical proposals |
| [docs/architecture.md](docs/architecture.md) | Stack, modules, structure |
| [docs/decisions/](docs/decisions/) | Why choices were made |
| [docs/specs/](docs/specs/) | One spec per feature |
| [docs/tasks.md](docs/tasks.md) | Current status and next work |
| [git-log.md](git-log.md) | History of changes in plain language |

## Workflow

1. **Context.** The owner explains the business problem. Write it into requirements, with open questions for every gap.
2. **Spec.** For each feature, write `docs/specs/NNN-name.md` from the [template](docs/specs/_template.md).
3. **Approve.** The owner approves the spec. No code before that.
4. **Plan.** Break the spec into small tasks in [docs/tasks.md](docs/tasks.md).
5. **Build.** One task at a time, with its tests. Stay inside the spec.
6. **Verify.** Run tests, type check, and lint. Report failures and skipped steps as they are.
7. **Record.** Update tasks, docs, and `git-log.md`.

If the work shows that a spec is wrong or incomplete, stop and ask. Do not fill the gap in code.

## Stack (set by the owner)

| Area | Choice |
| --- | --- |
| Language | TypeScript everywhere |
| Monorepo | pnpm workspace with shared types, schemas, etc. |
| Package manager | pnpm only |
| Frontend | React + Vite |
| UI | shadcn/ui |
| Navigation | TanStack Router |
| Server state | TanStack Query |
| Backend | Hono + TypeScript |
| API | REST / Hono RPC |
| Live updates | SSE |
| Validation | Zod |
| Database | PostgreSQL |
| ORM | Drizzle |
| Local AI | Ollama (model undecided) |
| Testing | Vitest |
| Infrastructure | Docker Compose |
| Lint and format | Biome |

Do not add or replace a technology without approval.

## Structure

- `apps/api` (Hono, database, business rules), `apps/client` (React, including simulators), `packages/shared` (types and Zod schemas only). No other packages without approval.
- Feature-based modules on both sides: `api/src/modules/<feature>/`, `client/src/features/<feature>/`. Full tree in [docs/architecture.md](docs/architecture.md#workspace-layout).
- No authentication, login, or roles.

## Commands

| Command | Does |
| --- | --- |
| `docker compose up` | Starts database, migrations, seed, API (port 3000) and console (port 5173) |
| `docker compose up --build` | Same, after dependencies or root config change |
| `pnpm install` | Installs dependencies for work on the host |
| `pnpm test` | Vitest against `cargo_test`; needs the Compose database running |
| `pnpm lint` / `pnpm format` | Biome check / fix (Markdown excluded) |
| `pnpm typecheck` | TypeScript check of all packages |
| `pnpm --filter @cargo/api db:generate` | Generates a migration from the Drizzle schema files |

## Git

- Commit and push only when the owner asks.
- Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, ...).
- Add a `git-log.md` entry in the same commit as the change it describes.
- Never commit secrets or `.env` files.

## Definition of done

- Matches an approved spec, with no behaviour beyond it.
- Tests cover the spec's acceptance criteria and pass.
- Type check and lint pass.
- Docs and `git-log.md` are updated.
