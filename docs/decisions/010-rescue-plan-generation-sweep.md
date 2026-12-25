# 010. Rescue-plan generation and recomputation via one periodic sweep

- Date: 2026-12-26
- Status: accepted
- Approved by: owner (implementer's choice of mechanism, per [005-rescue-planner](../specs/005-rescue-planner.md)'s "mechanism is the implementer's choice")

## Context

BR-51 needs a rescue plan generated the moment a zone alert escalates to a declared cooling failure. BR-55 separately needs a critical zone's plans recomputed on a periodic sweep as trucks change (Q-70: periodic sweep, the same mechanism as [decision 008](008-no-signal-detection.md)'s no-signal check). Hooking generation into `alerts.service.ts`'s escalation code path would satisfy BR-51 alone, but would create a cross-module call from `alerts` into `rescue`, and would still need a separate sweep for BR-55's recompute.

## Decision

A single 5-second `setInterval` in `index.ts` calls `sweepRescuePlans(db)` (`rescue.sweep.ts`), registered the same way as `sweepNoSignalWarnings`. Each tick: finds every `zone_alerts` row that is `type = 'cooling_failure' AND status = 'open'` and either (a) has no `current` `rescue_plans` row, or (b) has a `current` row with `fullyCovered = false`; for each, calls `generateRescuePlan(db, zoneAlertId)`. A zone alert whose current plan is already `fullyCovered = true` is skipped — no need to churn a satisfied plan every tick.

This one sweep satisfies both rules at once: BR-51's trigger (a freshly escalated zone alert has no current plan yet, so the next tick generates one, within `RESCUE_SWEEP_INTERVAL_MS`) and BR-55's recompute (a still-partial plan is retried every tick as trucks change). Neither `alerts.service.ts` nor any other module needs to know `rescue` exists.

## Consequences

- A rescue plan appears within one sweep interval of a zone alert's escalation, not instantly on escalation — acceptable at this phase's scale (BR-7's seed data), the same trade-off decision 008 accepted for no-signal detection.
- `rescue` stays decoupled from `alerts`: it only reads `zone_alerts`, never writes to it or calls into `alerts.service.ts`.
- Tests call `sweepRescuePlans(db)` directly rather than waiting on the real interval, same as `sweepNoSignalWarnings`.
- No guard against two ticks overlapping if one ever ran longer than the interval: a loser would hit the `rescue_plans` partial unique index and throw, caught and logged rather than corrupting data — the same unhardened risk `sweepNoSignalWarnings` already accepted, not a new one. Revisit alongside that one if scale ever makes it likely.
