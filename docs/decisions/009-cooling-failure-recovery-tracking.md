# 009. Tracking a cooling failure's recovery for the close-case precondition

- Date: 2026-12-26
- Status: accepted
- Approved by: owner

## Context

BR-49 (and the phase 4 spec's close-case behaviour) requires that a case can close only once "every zone alert in it has recovered (an in-range reading, even though a cooling failure's own status stays open/`failed` until this point)." But T26's reading state machine, built for BR-42 ("a declared cooling failure stays open until a dispatcher closes it, even if cooling later recovers"), deliberately records nothing about a later reading once a zone has escalated to `cooling_failure` — a later in-range reading is a no-op beyond updating `zones.lastReadingAt`. Nothing persisted distinguishes "this cooling failure's zone is currently reading in range, just not yet closed" from "this zone is still actively out of range." Without that signal, the close action's BR-49 precondition cannot be checked.

## Options

- Track a per-alert recovered state: a nullable `zone_alerts.recovered_at`, set by `ingestReading` whenever a `cooling_failure` zone's reading is in range, cleared back to null on a later out-of-range reading. Close requires every open alert in the case to have it set.
- Store the zone's last reading value (or a last-in-range flag) on `zones` itself, updated by every reading regardless of alert state, and have close check that against the zone's class range at close time instead of a per-alert flag.
- Drop the automatic check for cooling failures specifically; closing with an open cooling failure just clears it, trusting the dispatcher's own written reason, with only the broken-down-trip precondition (BR-48) still enforced automatically.

## Decision

`zone_alerts` gains a nullable `recovered_at` timestamp. `ingestReading`, for a zone already in `cooling_failure`, now also sets `recovered_at = now()` on an in-range reading, and clears it back to `null` on an out-of-range reading — so it always reflects the zone's most recent reading, not just its first recovery. The close action's precondition checks, for every `zone_alerts` row on the case with `status = 'open'`: a `warning`-type row always blocks (it is only ever open while still actively out of range — a recovered plain warning clears itself per BR-42); a `cooling_failure`-type row blocks unless `recovered_at` is not null.

## Consequences

- `ingestReading`'s cooling-failure branch (previously a pure no-op beyond `lastReadingAt`) now writes one column; this has no visible effect until T31's close action reads it.
- The phase 4 data model in [004-alerts-triage](../specs/004-alerts-triage.md) is amended: `zone_alerts` gains `recovered_at`.
