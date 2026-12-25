# 007. Phase 4 drives the existing trip/zone status fields

- Date: 2026-12-26
- Status: accepted
- Approved by: owner

## Context

Phase 2 already gave `zones` a `status` (`ok`/`failed`, BR-5) and `trips` a `status` that includes `broken_down` (BR-5), with one write path per entity built for exactly this (decision 006), explicitly intended for "the IoT simulator (phase 4)" to call. The phase 4 spec ([004-alerts-triage](../specs/004-alerts-triage.md)) was drafted without reusing either — it proposed a `zone_alerts.type` and a standalone `truck_faults` table as fully separate representations, which would leave the console with two disconnected signals for the same fact.

## Options

- Keep phase 4's alert/fault tracking fully separate from the existing status fields.
- Phase 4 writes the existing `zones.status` and `trips.status` fields in the same transaction as its own alert/case logic, through decision 006's write path, and drops the now-redundant `truck_faults` table.

## Decision

- A breakdown event sets `trips.status = 'broken_down'` through decision 006's existing write path, in the same transaction as opening/joining the truck's emergency case. The standalone `truck_faults` table from the draft spec is dropped; breakdown metadata (`raised_at`, `resolved_at`, `resolved_by`, `resolve_reason`) is added as columns on `trips` instead. No separate case-link column is needed: the case a broken-down trip belongs to is found via the trip's existing `truck_id` against `emergency_cases.truck_id`.
- A dispatcher's "resolve breakdown" action (BR-48) always sets the trip's status back to `in_transit` — a breakdown can only happen to a truck currently on the road, so that is the only prior status to restore.
- A zone's escalation from a plain warning to a declared cooling failure (BR-18) sets `zones.status = 'failed'`, written in the same transaction as the `zone_alerts` row's escalation. It reverts to `'ok'` only when the containing case is closed (BR-47, BR-49), matching BR-42's "stays open until a dispatcher closes it."
- `zone_alerts` keeps only what `zones.status` cannot express: the plain-warning sub-state (before escalation), and the `opened_at` timestamp that anchors the spoilage clock (BR-21, BR-43).

## Consequences

- `zones.status` and `trips.status` become the single source of truth for "is this zone's cooling currently failed" / "is this truck currently broken down," read directly by the Trucks module's existing routes and console views with no change there.
- Decision 006's manual `PATCH /api/zones/:id/status` and `PATCH /api/trips/:id/status` routes still exist for manual testing, but calling them on a zone/trip that phase 4's automated pipeline is also managing can now race with it; this is a known limitation, not resolved here.
- The phase 4 data model in [004-alerts-triage](../specs/004-alerts-triage.md) is amended: `truck_faults` is removed in favour of columns on `trips`.
