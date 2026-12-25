# 008. No-signal detection via a periodic sweep

- Date: 2026-12-26
- Status: accepted
- Approved by: owner (implementer's choice of mechanism, per [004-alerts-triage](../specs/004-alerts-triage.md)'s "configuration values... mechanism is the implementer's choice")

## Context

BR-19 raises a "no signal" warning after 60 seconds of silence from a zone's device. Unlike every other alert in phase 4, nothing ever arrives to trigger this check — there is no message to react to, only the absence of one. R-13 (live updates) and the phase 4 done-when criterion ("a simulated failure shows the affected cargo live") both need this to surface promptly, without the console having to poll for it.

## Options

- Compute staleness lazily, only when `GET /api/emergency-cases` (T30) is read. Simplest, but a silent zone would not appear live until the console's next fetch, and no SSE event would ever fire for it.
- A periodic sweep in the API process: every few seconds, check every zone's `last_reading_at` against the 60-second threshold, open a no-signal warning (and the truck's case, if needed) the moment one crosses it, and publish an event the same way every other alert does.

## Decision

A 5-second `setInterval` in `index.ts` calls `sweepNoSignalWarnings(db)` (`alerts.no-signal.ts`). Each tick: finds zones with a `last_reading_at` older than `NO_SIGNAL_SECONDS` (BR-19) and no open `zone_no_signal_warnings` row; for each, takes the same zone/truck advisory locks as reading ingestion (decision applied in T26), opens/joins the truck's case, inserts the warning row, writes an audit entry, and publishes an event — exactly as if a reading had triggered it. Clearing (BR-46) is reactive, not swept: `ingestReading` (T26) clears any open no-signal warning on a zone the moment any new reading for it arrives, in range or not.

## Consequences

- A silent zone surfaces within 5 seconds of crossing the threshold, not only on the console's next fetch, keeping it consistent with every other alert's live-event behaviour.
- The interval is in-process: it runs only while the API server process is up, and a lagging sweep (e.g. many zones, a slow tick) delays detection by at most one extra interval. Acceptable at this phase's scale (BR-7's seed data); revisit if that changes.
- Tests call `sweepNoSignalWarnings(db)` directly rather than waiting on the real interval.
