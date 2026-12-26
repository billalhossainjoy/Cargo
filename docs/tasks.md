# Tasks

## Now

Phase 6 is done: built, committed and accepted by the owner (see "Done (phase 6)"). Next:

- [x] Owner reviews phases 5 and 6.
- [x] Owner answers Q-75 to Q-77 (BR-84 to BR-86).
- [x] Draft the phase 7 spec ([007-dispatcher-decisions](specs/007-dispatcher-decisions.md)).
- [x] Owner answers Q-78 to Q-95 (BR-60 to BR-76).
- [x] Owner answers Q-96 to Q-100 (BR-77 to BR-81).
- [x] Owner approves the phase 7 spec.
- [x] Build phase 7 (below), not yet committed.
- [x] Owner answers Q-102 (BR-83).
- [ ] Owner reviews phase 7.
- [x] Fix the `booking-surge` intermittent failure (database connection wait, [decision 013](decisions/013-database-connection-wait.md)).
- [ ] `alerts-no-signal` has failed intermittently before; it did not reproduce in 15 full runs on 2026-12-26.

## Phase 7 tasks

From the [approved spec](specs/007-dispatcher-decisions.md). Built directly, without the `reviewer` agent. Console pages were loaded in headless Chrome; the decision controls were not clicked through.

- [x] T51. Rescue planner excludes unhealthy trucks (BR-78).
- [x] T52. Schema and migration: decisions, rescues and legs, plan version and rejected marker, allocation risk status, rescue-trip flag.
- [x] T53. Shared Zod types for decisions, risk status, conflicts and audit entries.
- [x] T54. Plan versions and suppression of rejected plans (BR-66, BR-71).
- [x] T55. Approve: re-checks, pallet order, rescue trips, one winner, losing attempts (BR-31, BR-61 to BR-67, BR-79).
- [x] T56. Reject and override (BR-68 to BR-71).
- [x] T57. Transfer confirmation, rescue end, case close, cancellation and booking restrictions (BR-49, BR-60, BR-63, BR-77, BR-80).
- [x] T58. Risk status per allocation (BR-72 to BR-74, BR-81).
- [x] T59. Conflict and audit history endpoints (BR-75, BR-76).
- [x] T60. Console: decisions, transfer confirmation, risk status, conflicts, audit history, conflict simulator.
- [x] T61. Check the acceptance criteria, review, update docs and `git-log.md`.

## Done (phase 6)

Phase 6, from the [approved spec](specs/006-ai-explanations.md). T46 to T48 and T49 were built by parallel agents, then reviewed by the `reviewer` agent and fixed:

- [x] T43. Ollama in Docker Compose; a short speed test on the dev machine to pick the model (BR-39); record the choice as a decision.
- [x] T44. Rescue module: `rescue_plan_explanations` schema and migration (BR-57 to BR-59).
- [x] T45. Shared Zod types: the model's expected output shape, and the explanation fields added to the rescue-plans API response.
- [x] T46. Explanation generation: build the prompt from the engine's real per-attempt figures for all three outcomes (full/partial/none, BR-58), call Ollama with a 30-second timeout, validate output with Zod, store ready/unavailable, write the audit entry (BR-38, BR-40).
- [x] T47. BR-59's reuse-vs-regenerate comparison; wire generation into the rescue sweep (decision 010) so an attempt runs after each plan-generation attempt without blocking it.
- [x] T48. Extend `GET /api/emergency-cases/:id/rescue-plans` with each zone alert's explanation state/text; publish `rescue-plan-explanation`.
- [x] T49. Console: show each zone alert's explanation (ready/pending/unavailable) in the Emergency Cases view.
- [x] T50. Check the spec's acceptance criteria end-to-end; update docs and `git-log.md`.

## Done (phase 5)

Phase 5, from the [approved spec](specs/005-rescue-planner.md), one task at a time. T37–T40 (the rescue engine and its API) and T41 (console) were built by two parallel subagents against a shared, pre-built contract (`packages/shared/src/rescue.ts`, the schema and migration) — the same approach phase 4 used for T32/T33 — then reviewed together by the `reviewer` agent before being marked done:

- [x] T35. Rescue module schema and migration: `rescue_plans`, `rescue_plan_legs`; config for the transfer minutes (BR-23) and sweep interval (BR-55).
- [x] T36. Shared Zod types for a rescue plan and its legs in `packages/shared` — the contract the engine and console both built against.
- [x] T37. Rescue engine: position/drive-time estimate (BR-24, BR-52, including an in-transit candidate), candidate discovery and filtering (BR-25, BR-3), the detour/deadline safety check (BR-26, BR-53), the fit-within-spoilage check (BR-23, BR-27).
- [x] T38. Rescue engine: splitting (BR-28), ranking and tie-break (BR-30, BR-54), the late flag (BR-29), critical/partial handling (BR-32) — persists `rescue_plans`/`rescue_plan_legs`, supersedes the prior current plan rather than deleting it (BR-38), publishes events.
- [x] T39. Trigger wiring: one periodic sweep covers both BR-51's trigger and BR-55's recompute ([decision 010](decisions/010-rescue-plan-generation-sweep.md)), rather than a hook into the alerts module — keeps `rescue` decoupled from `alerts`.
- [x] T40. `GET /api/emergency-cases/:id/rescue-plans`.
- [x] T41. Console: Emergency Cases view shows each case's rescue plan(s) — full/partial/critical, legs, late flag — read-only (approval is phase 7); live via the existing SSE channel (`rescue-plan` event).
- [x] T42. Checked the spec's acceptance criteria end-to-end against the actual test files (all 10 pass — see [005-rescue-planner.md](specs/005-rescue-planner.md#acceptance-criteria)); whole-workspace `pnpm typecheck`, `pnpm lint`, and `pnpm test` pass (124/124). The `reviewer` agent found no invented business rules and confirmed BR-31 (no capacity/booking/trip row ever written by generation) and BR-56 (no booking/trip status ever changed) hold throughout; it also found two documentation gaps, now fixed: `docs/tasks.md` was stale (this entry), and one acceptance-criteria test citation overstated its own test's coverage (corrected in the spec to note that case is unreachable by construction rather than separately tested). Two judgment calls are called out, not silently decided: the late flag (BR-29) checks every leg against the *earliest* deadline among a zone's several stranded bookings rather than each leg's own cargo's deadline specifically (documented in the spec's Behaviour section — worth the owner confirming), and the new sweep has the same unhardened overlapping-tick risk `sweepNoSignalWarnings` already had (decision 010, not a new risk). As in phases 2–4, the console's own rendering is verified by code review, the typechecked production build, and the API-level tests, not by opening it in an actual browser.

## Done (phase 4)

Phase 4, from the [approved spec](specs/004-alerts-triage.md), one task at a time:

- [x] T24. Alerts module schema and migration: `iot_messages` (with a check constraint matching its target column to its message type), `emergency_cases` and `zone_alerts` (each with a partial unique index enforcing one open row per truck/zone), `zone_no_signal_warnings`; `zones.last_reading_at`; `trips.predicted_arrival_at`, `broken_down_at`, `resolved_at`, `resolved_by`, `resolve_reason`. No `truck_faults` table — decision 007 reuses `zones.status`/`trips.status` instead.
- [x] T25. IoT message idempotency helper (`recordIotMessage`): records a message ID before any effect, skips a repeat with the same content, errors on a reused ID with different content; race-safe via `onConflictDoNothing` on the unique constraint, no 24-hour expiry needed (unlike booking's, decision 002) since a message ID is never legitimately reused. Used by every ingestion route from here on.
- [x] T26. Alerts module: `POST /api/iot/readings` — per-zone warning/cooling-failure state machine (open, clear, escalate in place), spoilage clock anchored at the first bad reading, `last_reading_at` updated, audit entry, events. Added `temperature_classes.spoilage_limit_minutes` (BR-21, stored as data alongside the class's range rather than hardcoded in code) with a migration backfill. Advisory locks (`pg_advisory_xact_lock`, zone then truck, always in that order) serialize concurrent readings/case-opens since there's no existing row to `FOR UPDATE` the first time.
- [x] T27. Alerts module: no-signal detection ([decision 008](decisions/008-no-signal-detection.md) — a 5-second in-process sweep, since nothing ever arrives on its own to trigger this check). Opens/joins the truck's case on a stale zone; `ingestReading` clears it reactively on the next reading, in range or not (BR-46).
- [x] T28. Alerts module: `POST /api/iot/breakdowns` — sets the truck's active trip to `broken_down` (decision 007; `trucks.setTripStatusTx` extracted so this can run inside the alerts module's own transaction) and opens/joins the truck's case, no clock, audit entry, event. 404 if the truck has no active trip; a second breakdown while already `broken_down` has no further effect.
- [x] T29. Alerts module: `POST /api/iot/delays` — updates `trips.predicted_arrival_at`; at-risk bookings computed on read against `bookings.latest_arrival_at`, no case/clock joined.
- [x] T30. Emergency cases: `GET /api/emergency-cases` — cases with their alerts/no-signal/faults, sorted by least time left before spoilage. `listEmergencyCases` (alerts.repository.ts) runs three parallel queries (cases+truck name, zone alerts+spoilage limit, no-signal warnings, broken-down trips by truckId) and assembles/sorts in JS, matching `listBookings`' convention. `spoilageDeadlineAt` is computed on read from each open alert's `openedAt` + its zone's class's `spoilageLimitMinutes` (null if the class has none); a case's `soonestSpoilageDeadlineAt` is the minimum over only its open alerts. Sort: open cases first by soonest deadline (no-clock cases last among them), then closed cases most-recently-closed first.
- [x] T31. Dispatcher actions: `POST /api/emergency-cases/:id/resolve-breakdown` and `POST /api/emergency-cases/:id/close`, with their preconditions and audit entries. Found mid-build that closing's BR-49 precondition ("every zone alert has recovered") had nothing to check against — `ingestReading` never recorded a cooling failure's later in-range readings (BR-42 deliberately leaves its status alone) — so added `zone_alerts.recovered_at` ([decision 009](decisions/009-cooling-failure-recovery-tracking.md)), set/cleared by every reading once a zone is in `cooling_failure`. Resolve clears every `broken_down` trip on the case's truck at once (BR-48) and records `resolvedBy`/`resolveReason`. Close rejects if any open `warning` row exists or any open `cooling_failure` row has `recovered_at` still null, or the truck has a `broken_down` trip (BR-49); on success it clears each cooling-failure alert, reverts its zone to `ok` (decision 007), and records `closedBy`/`closeReason`. Both actions validate `dispatcherName` against the seeded `dispatchers` table (BR-37) and write to `auditEntries.actor`.
- [x] T32. Console: Emergency Cases view — case list, alert/fault detail, resolve/close controls, at-risk bookings. New `/emergency-cases` page/nav entry ("Cases"): `EmergencyCasesCard` lists each case's truck, status, zone alerts (with a distinct "recovered — awaiting dispatcher" badge for an open cooling failure whose `recoveredAt` is set, decision 009), no-signal warnings, broken-down trip, soonest spoilage deadline, and closed-case history; "Resolve breakdown" (shown only when a trip is broken down) and "Close case" open a Sheet form (dispatcher picked from the new `GET /api/dispatchers`, BR-37, + a written reason) and surface the server's rejection message on a 409/400. At-risk bookings from a delay event are shown where they're computed — the IoT simulator's own result area (T33) — since nothing persists a delay-warning record (BR-20, BR-45).
- [x] T33. IoT simulator in the client: readings (in/out of range), breakdown, delay, and a retry with a repeated message ID. One `IotSimulator` card with three sections (reading/breakdown/delay), each with its own send + "retry last (same message id)" controls and a raw result readout; the delay section also lists `atRiskBookingIds` from the response. Built in parallel with T32 by two subagents against a shared, pre-built client API layer (`features/alerts/api/alerts.{keys,queries,mutations}.ts`, `hooks/use-live-case-events.ts`) to avoid file conflicts; verified independently (typecheck/lint) then wired together and re-verified as a whole (build, typecheck, lint, full `pnpm test`).
- [x] T34. Check the spec's acceptance criteria end-to-end; update docs and `git-log.md`. All 15 criteria in [004-alerts-triage.md](specs/004-alerts-triage.md#acceptance-criteria) checked off against the actual test files that cover them; two gaps found and closed while checking — the close/resolve tests didn't assert the audit entry BR-38/BR-47 require, so that assertion was added to both. Full `pnpm test` (107/107), `pnpm typecheck`, and `pnpm lint` pass for the whole workspace; the client also builds (`pnpm --filter @cargo/client build`). As in phases 2–3, the console's own rendering is verified by code review, the typechecked build, and the API/SSE-level tests, not in an actual browser — no browser tool was available in this session.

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

- [x] Owner approves the phase 5 spec.
- [x] Draft the phase 5 spec (rescue plan generation and ranking); owner answered Q-44, Q-45, Q-64 to Q-71 along the way.
- [x] Owner reviews phase 4.
- [x] Owner approves the phase 4 spec.
- [x] Draft the phase 4 spec (alerts and triage); owner answered Q-42, Q-43, Q-46, Q-54 to Q-61 along the way.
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
