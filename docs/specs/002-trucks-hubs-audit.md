# 002. Trucks, hubs, and audit

- Status: approved
- Requirements: BR-1 to BR-7, BR-38, R-13 (groundwork)
- Approved by / date: owner, 2026-12-25

## Goal

A static picture of the physical network — hubs, drive times, trucks, their temperature zones, and trips — loaded from seed data, visible in the console, kept current over SSE, with the append-only audit infrastructure that every later phase writes into.

## Scope

In:
- Temperature classes as data (BR-2), seeded with frozen and chilled.
- Hubs, hub-to-hub drive times, trucks, zones, trips, dispatcher names — all from seed data (BR-1, BR-4 to BR-7).
- Read endpoints for hubs, trucks (with zones), and trips (with free slots).
- The events table and SSE channel from [decision 003](../decisions/003-live-updates.md), with replay on reconnect.
- The append-only audit table from [decision 002](../decisions/002-consistency-and-audit.md), ready for later phases to write to in their own transactions. No business action in this phase produces an audit row.
- A minimal manual status-change action for trip status and zone status, on the Trucks module's service layer, writing an event in the same transaction ([decision 006](../decisions/006-manual-status-change-foundation.md)). Phase 3's ERP simulator and phase 4's IoT simulator call this same service method.
- Console view listing hubs, trucks with their zones and free slots, and trips, with a manual control to trigger the status-change action above and prove the live update.

Out:
- Booking, Allocation, idempotency (phase 3).
- Alerts, Emergency (phase 4).
- Rescue Planner (phase 5).
- AI explanations (phase 6).
- Dispatcher decisions and the audit/history console view (phase 7) — phase 2 only builds the table and the write path.
- ERP and IoT simulators themselves (phases 3 and 4) — only the status-change service method they will call is built now.
- Authentication.

## Behaviour

- Temperature classes are rows, not hardcoded values, so more can be added later (BR-2).
- A truck has one or more zones, each with one temperature class and a fixed pallet slot count (BR-1).
- A trip is a direct run between two hubs with a departure and arrival time (BR-4).
- Free slots for a trip are counted per trip, per zone (BR-4). Every seeded trip in this phase is at full free capacity; no trip is seeded partly booked, and no booked-slot counter exists ahead of the Booking module (BR-7). Partly booked trips arrive in phase 3 as real booking rows.
- Trip status is one of scheduled, in transit, completed, broken down; zone status is cooling ok or failed (BR-5).
- Hubs, trucks, and trips exist only as seed data in this phase; nothing in the API creates them (BR-6). The one exception is status: a manual action can set an existing trip's or zone's status directly, with no transition rules of its own — those arrive with the simulators that reuse this path in phases 3 and 4 (decision 006).
- Seed data provides 4 hubs with generic names, 10 trucks, about 20 trips with times relative to startup, standby trucks, dispatcher names, and hub-to-hub drive times (BR-7). Exact figures are the implementer's choice: reasonable, deterministic, internally consistent, and sufficient to support every demonstration scenario this spec and phase 1's needs require.
- Every change that later phases make is written to the audit table in the same transaction as the change (decision 002). This phase adds no audit-writing action of its own — the manual status-change action is not one of BR-38's audit categories.
- Every change is also written as an event in the same transaction, pushed over SSE, and replayable after a reconnect (decision 003).
- The console shows seeded hubs, trucks with zones and free slots, and trips, and reflects a status change live, without a page refresh, when the manual action is triggered.

## Data

Proposed tables (technical proposal, pending approval alongside this spec):

| Table | Columns |
| --- | --- |
| `temperature_classes` | id, name, set_point, out_of_range_above |
| `hubs` | id, name |
| `hub_drive_times` | from_hub_id, to_hub_id, minutes |
| `trucks` | id, name, standby_hub_id (nullable — set only while the truck has no trip) |
| `zones` | id, truck_id, temperature_class_id, slot_count |
| `trips` | id, truck_id, origin_hub_id, destination_hub_id, departs_at, arrives_at, status |
| `dispatchers` | id, name |
| `events` | id, sequence, created_at, entity_type, entity_id, payload |
| `audit_entries` | id, occurred_at, category, entity_type, entity_id, summary, payload, actor |

`audit_entries.category` holds the kinds listed in BR-38 (booking, rejection, alert, fault, rescue_plan, ai_text, decision, losing_attempt) plus any later phase adds. Database rules block update and delete on `audit_entries` (decision 002).

## API and events

| Endpoint | Returns |
| --- | --- |
| `GET /api/hubs` | Hubs and hub-to-hub drive times |
| `GET /api/trucks` | Trucks with their zones (class, slot count) and current standby hub if any |
| `GET /api/trips` | Trips with truck, origin/destination hub, times, status, and free slots per zone |
| `GET /api/events` | SSE stream of events, replayed from a given sequence on reconnect |
| `PATCH /api/trips/:id/status` | Sets a trip's status directly; writes an event. Foundation for phase 3's ERP simulator. |
| `PATCH /api/zones/:id/status` | Sets a zone's status directly; writes an event. Foundation for phase 4's IoT simulator. |

## Failure cases

- Seed step run again on an already-seeded database: no duplicate rows, consistent with phase 1.
- SSE client reconnects after missing events: it receives the events it missed, in order, from the replay.
- Malformed `Last-Event-ID` on reconnect: the stream starts from the current position instead of failing.

## Acceptance criteria

- [ ] Given a fresh start, when the console is opened, then it lists the seeded hubs, trucks with their zones at full free capacity, and trips. Verified so far only that the API returns this data correctly (`trucks-routes.test.ts`) and that the console's components read and render it (code review, successful build); not yet verified by actually opening the console in a browser — no browser tool was available in this session.
- [x] Given the seed step runs twice, then the second run adds nothing. Verified by `seed.test.ts`.
- [ ] Given the manual status-change action is triggered for a trip or zone, when it runs, then the console updates without a refresh. Verified so far only that the write path (PATCH route → event → SSE) works end to end (`trucks-status.test.ts`, `events-sse.test.ts`, and a live curl PATCH against the running stack); not yet verified that the console itself re-renders live, which needs a real browser.
- [x] Given a console client disconnects and reconnects, when it reconnects, then it receives any events it missed, in order. Verified by `events-sse.test.ts` at the SSE level; the browser's native `EventSource` handles resending `Last-Event-ID`.
- [x] `pnpm lint` and `pnpm typecheck` pass for the whole workspace. Automated tests cover the seed, the read routes, the write routes, and SSE replay; the console's own rendering and live-update behaviour has not been checked in a browser.

## Open questions

None. Q-48, Q-49, and Q-50 are answered — see [decision 006](../decisions/006-manual-status-change-foundation.md) and [BR-7](../requirements.md#trucks-temperature-seed-data).
