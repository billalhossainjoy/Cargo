# Tasks

## Now

- [ ] Draft the phase 4 spec (alerts and triage).

## Done (phase 3)

Phase 3, from the [approved spec](specs/003-booking-allocation.md), one task at a time:

- [x] T13. Booking module schema and migration: `bookings`, `booking_allocations`, `trip_zone_capacity` (with a backfill for trips seeded in phase 2), `idempotency_keys`.
- [x] T14. Idempotency helper: look up a key, compare request content, store/replay the response; used by both write routes below.
- [x] T15. Booking module: trip/zone selection and splitting (BR-9, BR-10) — earliest arrival within deadline, then fewest free slots remaining, then lower trip ID.
- [x] T16. Booking module: `POST /api/bookings` — select/split, all-or-nothing save with row locks and the capacity check, audit entry, events; rejects with a reason when nothing fits.
- [x] T17. Booking module: `POST /api/bookings/:id/cancel` — blocked if any allocated trip has departed, else frees capacity atomically; event published.
- [x] T18. Extend `PATCH /api/trips/:id/status` (decision 006) to move affected bookings to `in_transit`/`delivered` in the same transaction.
- [x] T19. Trucks module: `GET /api/trips` free-slot computation reads `trip_zone_capacity` instead of assuming zero bookings.
- [x] T20. Console: Bookings view — list with status, a cancel control.
- [x] T21. ERP simulator in the client: single booking, surge (concurrent requests), retry (same idempotency key). Scaled to 20 concurrent requests for a clickable live demo; BR-16's exact 500/50 figures are exercised by T22's automated test, not this UI.
- [x] T22. Surge test: 500 concurrent requests for 50 remaining slots (BR-16), against a real database.
- [x] T23. Check the spec's acceptance criteria end-to-end; update docs and `git-log.md`. As with phase 2, the console's own rendering (the Bookings page, the ERP simulator's controls) is verified by code review, the typechecked build, and API/SSE-level tests, not by opening it in an actual browser — no browser tool was available in this session.

## Done (phase 2)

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

## Done

- [x] Owner reviews phase 3.
- [x] Owner reviews phase 2.
- [x] Draft the phase 3 spec (booking, allocation, idempotency).

- [x] Draft the phase 2 spec (trucks, hubs, audit).
- [x] Owner answers Q-48, Q-49, Q-50 and approves the phase 2 spec.

- [x] Set up the AI workflow documents.
- [x] Record the business context as requirements and open questions.
- [x] Draft the implementation plan.
- [x] Interview the owner and record the decisions.
- [x] Owner approves the implementation plan.
- [x] Owner approves the phase 1 spec.
- [x] Phase 1: [Foundation](specs/001-foundation.md) (workspace, API, database, console, Docker Compose).
