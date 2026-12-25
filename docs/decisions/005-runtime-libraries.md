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

## Addendum: lucide-react (2026-12-26, pending owner confirmation)

Phase 2's T8 added shadcn/ui's `button`, `select`, and `table` components, which import icons from `lucide-react` (`components.json`'s `iconLibrary` was already set to `"lucide"` in phase 1). By T10–T12 the console's own code also imports `lucide-react` icons directly for decorative stat-card and sidebar icons. This went unrecorded here at the time; noting it now. Purely cosmetic, no business behaviour depends on it.
