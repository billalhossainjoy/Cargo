# Tasks

## Now

Phase 2, from the [approved spec](specs/002-trucks-hubs-audit.md), one task at a time:

- [x] T1. Audit module: append-only `audit_entries` table and migration; database blocks update and delete; a `recordAuditEntry` writer other modules call inside their own transaction. Not called by anything yet.
- [x] T2. Events module: `events` table and migration; a `publishEvent` writer (insert + `pg_notify`) other modules call inside their own transaction.
- [x] T3. Events module: `GET /api/events` SSE route — streams new events via `LISTEN`, replays missed ones by `Last-Event-ID` from the table.
- [x] T4. Trucks module schema and migration: `temperature_classes`, `hubs`, `hub_drive_times`, `trucks`, `zones`, `trips`, `dispatchers`.
- [x] T5. Trucks module seed: deterministic data matching BR-7, safe to run twice.
- [x] T6. Trucks module read routes: `GET /api/hubs`, `GET /api/trucks`, `GET /api/trips` (free slots per trip/zone).
- [x] T7. Trucks module write routes: `PATCH /api/trips/:id/status`, `PATCH /api/zones/:id/status` — set status directly, publish an event (decision 006); no audit row.
- [x] T8. Console: page listing hubs, trucks with zones/free slots, and trips; subscribes to `/api/events` for live updates; a manual control calling T7's routes.
- [x] T9. Check the spec's acceptance criteria end-to-end; update docs. Two criteria (console lists seeded data; console updates live without a refresh) are verified only down to the API/SSE layer, not in an actual browser — see the spec's acceptance criteria for detail.
- [x] T10. Restyle the T8 console into a dashboard layout with shadcn/ui: same hubs/trucks/trips data and live updates, no new data or endpoints — a visual/layout change only (e.g. summary stat cards, a clearer grid), not a new spec.
- [x] T11. Add a sidebar and navigation shell (shadcn/ui), with the dashboard as its only page; removed the phase 1 health check page from the console (the `/api/health` endpoint itself is unchanged — owner asked for the frontend page specifically).
- [x] T12. Split the single dashboard page into separate "Trucks" (hubs + trucks) and "Trips" pages, each its own nav item; `/` now redirects to `/trucks`.

Two follow-up fixes after T12, not tied to a task number: the status `Select`'s dropdown positioned wrong inside a scrolling table (switched to Radix's `popper` positioning), and its dropdown had no background color (`--popover`/`--popover-foreground` were missing from `globals.css`).

## Next

- [ ] Owner reviews phase 2 once T1–T12 and the two follow-up fixes above are done.

## Done

- [x] Draft the phase 2 spec (trucks, hubs, audit).
- [x] Owner answers Q-48, Q-49, Q-50 and approves the phase 2 spec.

- [x] Set up the AI workflow documents.
- [x] Record the business context as requirements and open questions.
- [x] Draft the implementation plan.
- [x] Interview the owner and record the decisions.
- [x] Owner approves the implementation plan.
- [x] Owner approves the phase 1 spec.
- [x] Phase 1: [Foundation](specs/001-foundation.md) (workspace, API, database, console, Docker Compose).
