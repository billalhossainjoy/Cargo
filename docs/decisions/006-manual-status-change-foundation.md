# 006. Manual status-change foundation for trips and zones

- Date: 2026-12-25
- Status: accepted
- Approved by: owner

## Context

Phase 2's done-when criterion needs a change to appear live in the console, but the ERP and IoT simulators that will actually drive trip and zone status changes are not built until phases 3 and 4 (Q-48 in [open-questions.md](../open-questions.md)).

## Options

- Seed some trips and zones in varied statuses and leave the "change appears live" criterion to phase 3 or 4, when a simulator first exists.
- A minimal manual status-change action, built on the real service and event path, that later simulators call into instead of a separate one.

## Decision

Phase 2 adds one write path per entity — trip status and zone status — on the Trucks module's service layer, writing an event in the same transaction (decision 003). It changes the status field directly, with no transition rules: BR-6 assigns that logic to "the simulator", which does not exist yet. The ERP simulator (phase 3) and IoT simulator (phase 4) call this same service method rather than building a parallel one.

## Consequences

- This is the one exception to BR-6's "seed data only": trucks, hubs, and trips themselves are still never created through the API, only an existing trip's or zone's status field is written.
- No audit entry is produced by this action alone — a bare status change is not one of the categories BR-38 lists for the audit trail. Phases 3 and 4 decide whether the alerts, faults, or other events they build on top of this path get audited, per BR-38.
- Phases 3 and 4 must add whatever transition and trigger rules their specs define; this path itself enforces none.
