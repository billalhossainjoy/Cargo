# 005. Supporting libraries

- Date: 2026-12-25
- Status: accepted
- Approved by: owner

## Context

Phase 1 needs libraries that the stack does not name.

## Options

The PostgreSQL driver `pg` or `postgres` (postgres.js).

## Decision

`pg`, `@hono/node-server`, `tsx` as the TypeScript runner, and Tailwind CSS 4 (required by shadcn/ui). Runtime is Node 24.

The shadcn/ui generator also adds its own dependencies: `radix-ui`, `class-variance-authority`, and `cn` (class merging, from the shadcn-ui repository, used in place of `clsx` with `tailwind-merge`).

## Consequences

LISTEN/NOTIFY (phase 2) needs a dedicated `pg` connection with its own reconnect handling.
