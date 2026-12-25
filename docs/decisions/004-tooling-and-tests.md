# 004. Lint, format, and database tests

- Date: 2026-12-25
- Status: accepted
- Approved by: owner

## Context

The project needs one lint and format setup, and tests that exercise real database locking.

## Options

- Biome, or ESLint with Prettier.
- A Compose test database, Testcontainers, or a mocked database.

## Decision

- Biome for lint and format.
- Vitest against a separate test database in the Docker Compose PostgreSQL.

## Consequences

- Fewer lint plugins than ESLint offers, for example for TanStack.
- PostgreSQL must be running before database tests.
