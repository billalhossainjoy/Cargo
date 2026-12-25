# 004. Alerts and triage

- Status: approved
- Requirements: R-3, R-4 (detection only; finding rescue trucks is phase 5), BR-17 to BR-22, BR-38 (audit writes for alerts/faults/closures), BR-41 to BR-50
- Approved by / date: owner, 2026-12-26

## Goal

Turn IoT temperature readings, breakdown events, and delay events into warnings, cooling failures, and one triaged emergency case per truck, so a dispatcher can see at a glance what cargo is at risk and how much time is left — with no duplicate effect from a retried message (R-3, R-4).

## Scope

In:
- IoT ingestion: temperature readings per zone and breakdown events, each with a unique message ID and processed at most once (BR-17, R-3).
- Per-zone warning and cooling-failure detection, with the 2-minute continuous-out-of-range escalation (BR-18).
- Per-zone "no signal" detection after 60 seconds of silence (BR-19).
- Delay events: comparing a trip's newest predicted arrival to its bookings' latest acceptable arrival, and warning dispatchers when it will be missed (BR-20).
- Per-zone spoilage clock, started by that zone's own first bad reading; chilled 60 minutes, frozen 120 minutes, configurable (BR-21, BR-43).
- Breakdown handling: sets the trip's existing status to `broken_down` and joins the truck's case, but starts no spoilage clock on its own ([decision 007](../decisions/007-alerts-reuse-status-fields.md), BR-41, BR-44).
- A zone's escalation to a declared cooling failure sets its existing `zones.status` to `failed`, reverting to `ok` only when the case closes (decision 007, BR-18, BR-42).
- One open emergency case per truck; alerts (zone warnings/failures, no-signal) and a broken-down trip join it; cases sorted by least time left before spoilage (BR-22, BR-44).
- Automatic clearing of a plain warning and of a no-signal warning when the condition resolves (BR-42, BR-46).
- A dispatcher action to resolve a breakdown (returns the trip to `in_transit`), and a separate action to close a recovered case once nothing inside it is still active (decision 007, BR-47, BR-48, BR-49).
- Audit entries for alerts, faults, and the two new dispatcher actions (BR-38).
- Events over SSE for new/escalated/cleared alerts, no-signal, delay warnings, and case open/close (R-13, [decision 003](../decisions/003-live-updates.md)).
- Console view: open emergency cases (sorted per BR-22), their alerts and faults, the "resolve breakdown" and "close case" actions, and delay warnings against affected bookings.
- IoT simulator in the client: temperature readings (in range and out of range), breakdown events, delay events, and retries with a repeated message ID (R-9, implementation plan phase 4).

Out:
- Rescue plan generation, candidate trucks, and ranking (phase 5, BR-23 to BR-32). R-4's "find trucks" half is deferred there; phase 4 only detects and triages.
- Dispatcher approve/reject/override of a rescue plan, and the conflict/history console view (phase 7, BR-33 to BR-37). The "resolve breakdown" and "close case" actions here are new, phase-4-only actions, not that workflow.
- AI explanations (phase 6).
- Any automatic rescue triggered by an alert, case, or fault (BR-19, BR-20, BR-41 all explicitly rule this out for their own event; nothing in scope here starts one either).
- A "truck repaired" or similar automatic signal — BR-17 defines only readings and breakdown events; the dispatcher's manual resolve action (BR-48) is the only way a trip leaves `broken_down` in this phase.
- Authentication.

## Behaviour

- Every IoT message (temperature reading or breakdown event) carries a unique ID. A message whose ID has already been processed has no second effect; this is checked before any alert, clock, or case logic runs (BR-17, R-3).
- A zone's **warning** opens at its first out-of-range reading. Its spoilage clock starts at that same moment (BR-18, BR-21, BR-43).
- If the zone receives an in-range reading while still a plain warning (not yet escalated), the warning clears automatically — the zone is back to normal, and its clock stops (BR-42).
- If the zone stays continuously out of range for 2 minutes without an in-range reading in between, the warning escalates in place to a **cooling failure**. The clock keeps counting from the original first bad reading, not from the moment of escalation (BR-18, BR-21).
- Once escalated to a cooling failure, a later in-range reading does not clear it. The zone's alert stays open — "recovered, awaiting dispatcher" — until the case containing it is closed (BR-42, BR-49). Which it is at any moment (recovered or still failing) is tracked by `recovered_at`: set on an in-range reading, cleared on an out-of-range one (decision 009).
- A zone silent for 60 seconds (no reading received) raises a **no-signal** warning on that zone, independent of whatever warning/failure state the zone was already in. It never starts a rescue (BR-19).
- A no-signal warning clears automatically the moment the zone receives another reading, whether that reading is in range or not; an out-of-range reading on resumption still raises its own warning per BR-18 (BR-46).
- A breakdown event sets the truck's current trip to `broken_down` (decision 006's existing write path) and opens no clock by itself. If the truck's temperature zones are otherwise fine, the case it joins shows the broken-down trip with no time pressure from spoilage, though BR-20's delay warning may still apply (BR-41, decision 007).
- There is one open emergency case per truck (BR-22). A zone warning, cooling failure, no-signal warning, or broken-down trip all join the truck's single open case — opening one if none is open yet (BR-22, BR-44). A delay event never joins or opens a case; it is shown as its own warning against the affected booking/trip (BR-45).
- Open cases are sorted by least time left before spoilage: the soonest spoilage deadline among the case's still-open zone clocks. A case with no clock still running (e.g. only a broken-down trip, or every clock cleared/escalated-and-recovered) sorts after every case that still has one (BR-22).
- A delay event carries a trip's newest predicted arrival time, replacing whatever predicted arrival that trip had before. Every booking allocated to that trip whose latest acceptable arrival is now later than the predicted arrival is shown to dispatchers as at risk of a missed delivery. No case, clock, or rescue is started by this (BR-20, BR-45).
- A dispatcher resolves a breakdown with their own action: picking a name from the seeded list and a written reason. This sets the case's `broken_down` trip back to `in_transit` — a truck has at most one active trip, so at most one trip on a case is ever `broken_down` at a time; a second breakdown event while it is already `broken_down` has no further effect (BR-48, decision 007).
- A dispatcher closes a case with a separate action: picking a name from the seeded list and a written reason. Closing is only possible once every zone alert in the case has recovered (an open `warning` row always blocks, since a recovered plain warning clears itself per BR-42; an open `cooling_failure` row blocks unless its `recovered_at` is set, decision 009) and every trip in it is no longer `broken_down`. Phase 4 has no rescue operations, so that is the whole check here; a later phase that adds rescue operations (5, 7) must also require none active before a case can close (BR-47, BR-49).
- Resolving a breakdown and closing a case are each written to the audit trail, along with every alert raised, escalated, or cleared, and every breakdown raised (BR-38).
- Every alert raised/escalated/cleared, no-signal raised/cleared, breakdown raised/resolved, delay warning, and case opened/closed publishes an event over the existing SSE channel (R-13, [decision 003](../decisions/003-live-updates.md)).
- The IoT simulator, in the client, can send a single reading (in or out of range), a breakdown event, a delay event, and retry any of these with the same message ID (R-9, BR-17).

## Data

Proposed tables and columns (technical proposal, pending approval alongside this spec):

| Table | Columns |
| --- | --- |
| `iot_messages` | id, message_id (unique), zone_id or truck_id or trip_id, message_type (`reading`, `breakdown`, `delay`), payload_hash, processed_at — detects and skips a repeated message ID; no response body to replay, unlike `idempotency_keys` (decision 002), since ingestion has no caller waiting on a saved response. Covers delay events too (BR-50), though BR-17 only states the unique-ID guarantee for readings and breakdowns. |
| `emergency_cases` | id, truck_id, status (`open`, `closed`), opened_at, closed_at, closed_by, close_reason — a partial unique index keeps at most one `open` row per `truck_id` (BR-22) |
| `zone_alerts` | id, case_id, zone_id, type (`warning`, `cooling_failure`), status (`open`, `cleared`), opened_at, cleared_at, recovered_at — `opened_at` is the zone's first bad reading and anchors its spoilage clock (BR-21, BR-43); `type` flips from `warning` to `cooling_failure` in place at the 2-minute mark, `opened_at` unchanged; `recovered_at` tracks, for a `cooling_failure` row only, whether its zone's most recent reading was back in range — set on an in-range reading, cleared on an out-of-range one — since the row's own `status` stays `open` regardless (BR-42, BR-49, [decision 009](../decisions/009-cooling-failure-recovery-tracking.md)) |
| `zone_no_signal_warnings` | id, zone_id, case_id, opened_at, cleared_at — separate from `zone_alerts` since it can be open at the same time as a warning or cooling failure on the same zone (BR-19, BR-46) |

`emergency_cases` also gets a `truck_id`-to-`case_id` lookup used by the trip/zone writes below to find (or open) the truck's open case.

Per [decision 007](../decisions/007-alerts-reuse-status-fields.md), phase 4 reuses phase 2's existing status fields rather than a standalone fault table:
- `zones.status` (`ok`/`failed`, BR-5) is set to `failed` when a `zone_alerts` row escalates to `cooling_failure`, and back to `ok` only when the containing case closes. `zone_alerts` itself keeps only what this field can't express: the plain-warning sub-state and the `opened_at` anchor for the spoilage clock.
- `trips.status` (BR-5, already including `broken_down`) is set to `broken_down` by a breakdown event, through decision 006's write path, and back to `in_transit` by the dispatcher's resolve action (BR-48). `trips` gains `brokenDownAt`, `resolvedAt`, `resolvedBy`, `resolveReason` to record this without a separate table; the case a broken-down trip belongs to is found via the trip's existing `truckId` against `emergency_cases.truckId`, no extra link column needed.

`zones` (from phase 2) gains `last_reading_at`, used to detect the 60-second no-signal silence.

`trips` (from phase 2) also gains `predicted_arrival_at`, nullable, overwritten by each new delay event for that trip; null means on schedule (uses the trip's own `arrival_time`). A booking is shown as at risk when its `latest_arrival_at` is before its trip's current predicted arrival (falling back to `arrival_time` when null) — computed on read, not stored, since nothing persists a "delay warning" record (BR-20, BR-45).

Spoilage limits (chilled 60 min, frozen 120 min, BR-21) and the no-signal/cooling-failure thresholds (60 seconds, 2 minutes, BR-18, BR-19) are configuration values. The mechanism (env var vs. a settings table) is the implementer's choice, pending approval alongside this spec, consistent with BR-21's "configurable."

## API and events

| Endpoint | Behaviour |
| --- | --- |
| `POST /api/iot/readings` | Ingests one temperature reading for a zone. Requires a message ID; a repeated ID has no second effect. |
| `POST /api/iot/breakdowns` | Ingests one breakdown event for a truck. Requires a message ID; a repeated ID has no second effect. |
| `POST /api/iot/delays` | Ingests one delay event for a trip (new predicted arrival time). Requires a message ID; a repeated ID has no second effect. |
| `GET /api/emergency-cases` | Lists open (and, for history, closed) cases with their zone alerts, no-signal warnings, and any broken-down trip, for the console. |
| `POST /api/emergency-cases/:id/resolve-breakdown` | Dispatcher action (name, reason): sets every `broken_down` trip on the case back to `in_transit` (BR-48, decision 007). |
| `POST /api/emergency-cases/:id/close` | Dispatcher action (name, reason): closes the case if every zone alert has recovered and no trip on it is still `broken_down` (BR-47, BR-49); otherwise rejected. |

Events published: `case.opened`, `zone-alert.raised`, `zone-alert.escalated`, `zone-alert.cleared`, `no-signal.raised`, `no-signal.cleared`, `breakdown.raised`, `breakdown.resolved`, `case.closed`, `trip.delayed`, over `GET /api/events` ([decision 003](../decisions/003-live-updates.md)).

## Failure cases

- Same message ID, same content, repeated: no second alert, clock, case change, or audit entry.
- Same message ID, different content: rejected as an error (same pattern as BR-15's booking idempotency, extended here by R-3).
- A reading for a zone that is already in a cooling failure: ignored for clock/escalation purposes (the clock is already running and fixed to the first bad reading), but still updates `last_reading_at` so no-signal detection sees the zone as live.
- Closing a case with a still-`broken_down` trip, or any zone alert not yet recovered: rejected (BR-49).
- Resolving a breakdown on a case with no `broken_down` trip: rejected.
- A delay event for a trip with no bookings, or none that miss their deadline: accepted and recorded, but nothing is shown as at risk.

## Acceptance criteria

- [x] Given a zone's first out-of-range reading, when it is ingested, then a warning opens on the zone, its case opens if none was open for the truck, and its spoilage clock starts from that reading's time (BR-18, BR-21, BR-22, BR-43). — `alerts-readings.test.ts`
- [x] Given a zone in a plain warning, when an in-range reading arrives before 2 minutes continuously out of range, then the warning clears automatically and its clock stops (BR-42). — `alerts-readings.test.ts`
- [x] Given a zone continuously out of range for 2 minutes, when the next reading is ingested, then the warning escalates to a cooling failure in place, with the clock still anchored to the original first bad reading (BR-18, BR-21). — `alerts-readings.test.ts`
- [x] Given a zone in a declared cooling failure, when an in-range reading later arrives, then the alert's status stays open — it does not clear itself (BR-42). — `alerts-readings.test.ts`
- [x] Given a zone silent for 60 seconds, when the next check runs, then a no-signal warning opens on the zone and joins/opens the truck's case, without starting a rescue (BR-19, BR-22). — `alerts-no-signal.test.ts`
- [x] Given an open no-signal warning, when the zone's next reading (in or out of range) is ingested, then the no-signal warning clears automatically (BR-46). — `alerts-no-signal.test.ts`
- [x] Given a breakdown event for a truck with no other open alerts, when it is ingested, then the trip's status becomes `broken_down`, a case opens joined by it, and no spoilage clock runs (BR-41, BR-44, decision 007). — `alerts-breakdowns.test.ts`
- [x] Given a delay event whose predicted arrival is later than a booking's latest acceptable arrival, when it is ingested, then that booking is shown as at risk to dispatchers, with no case or clock involved (BR-20, BR-45). — `alerts-delays.test.ts`; shown in the console via the IoT simulator's own result area (T33), since nothing persists a delay-warning record
- [x] Given a later delay event for the same trip, when it is ingested, then it replaces the trip's previous predicted arrival for every at-risk check (BR-20). — `alerts-delays.test.ts`
- [x] Given a case with a still-`broken_down` trip and a recovered cooling failure, when a dispatcher attempts to close it, then the attempt is rejected (BR-49). — `alerts-case-actions.test.ts`
- [x] Given a case with every zone alert recovered and no trip still `broken_down`, when a dispatcher closes it with a name and reason, then the case closes and an audit entry is written (BR-47, BR-49, BR-38). — `alerts-case-actions.test.ts`
- [x] Given a second breakdown event for a trip already `broken_down`, when it is ingested, then it has no further effect; given a dispatcher then resolves the breakdown, the trip returns to `in_transit` (BR-48, decision 007). — `alerts-breakdowns.test.ts` (no further effect) and `alerts-case-actions.test.ts` (resolve)
- [x] Given a repeated IoT message with the same message ID and content, when it is ingested again, then it has no second effect on any alert, clock, case, or audit entry (BR-17, R-3). — `alerts-idempotency.test.ts`
- [x] Given open cases with different soonest spoilage deadlines, when the case list is requested, then they are sorted by least time left first (BR-22). — `alerts-cases.test.ts`
- [x] `pnpm lint` and `pnpm typecheck` pass for the whole workspace; automated tests cover the warning/escalation/clearing state machine, no-signal detection and clearing, breakdown join/resolve, case open/close with its preconditions, delay-warning replacement, idempotent message handling, and case sorting. Console rendering (the Emergency Cases page, resolve/close forms, IoT simulator) is verified by code review, the typechecked production build, and the API/SSE-level tests above, not by opening it in an actual browser — no browser tool was available in this session, same as phases 2 and 3.

## Open questions

None. Every open question raised while drafting and implementing this spec (Q-42, Q-43, Q-46, Q-54 to Q-63) is answered — see [requirements.md](../requirements.md#alerts-and-emergencies) (BR-41 to BR-50) and [open-questions.md](../open-questions.md).
