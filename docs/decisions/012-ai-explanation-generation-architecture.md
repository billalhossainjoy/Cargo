# 012. AI explanation generation architecture

- Date: 2026-12-26
- Status: accepted
- Approved by: owner (implementer's choice of mechanism, per [006-ai-explanations](../specs/006-ai-explanations.md)'s approved spec)

## Context

BR-57 to BR-59 need an AI explanation of each zone alert's current rescue-plan result, without ever delaying plan generation (BR-40, R-5) and without calling Ollama again for an unchanged result (BR-59). A model call can take longer than the 5-second sweep interval (decision 011), and `setInterval` does not wait for the previous tick.

## Decision

`sweepExplanations` (`rescue-explanation.sweep.ts`) runs after `sweepRescuePlans` finishes, on the same timer but not awaited by the next tick. It covers the zone alerts the plan sweep just attempted (which includes the no-feasible-plan outcome) plus every open cooling-failure alert with a current plan (which includes fully covered plans, that the plan sweep no longer visits). Only one run is active at a time, so a tick that arrives during a model call does nothing for explanations.

`maybeGenerateExplanation` compares the result fingerprint (BR-59) with the current `rescue_plan_explanations` row and returns if it matches a finished attempt. Otherwise it supersedes that row and inserts a `pending` one before calling Ollama, then settles it to `ready` or `unavailable`, writing the `ai_text` audit entry and the `rescue-plan-explanation` event. A result is discarded if the plan changed during the call, and the API returns an explanation only while it matches the current plan. Because runs never overlap, a `pending` row found at the start of an attempt was abandoned by a crash or restart and is retried.

## Consequences

- Explanations are generated one at a time, so several failing zones are explained one after another, each bounded by the 30-second timeout (BR-40). Plans are unaffected.
- The no-overlap guard is in process. It assumes one API process, as decisions 008 and 010 already do.
- After a plan changes, the console shows no old text; it shows "Generating explanation" until the new one is written.
- `rescue-explanation` stays as decoupled as `rescue` itself: it only reads `zone_alerts`/`rescue_plans`/`rescue_plan_legs` and writes its own table, never calling into `alerts` or changing phase 5's plan-generation logic.
- `rescue_plan_explanations` is keyed by `zoneAlertId`, not by `rescuePlanId` alone, with `rescuePlanId` nullable: BR-58's "no feasible plan at all" outcome (BR-32) deliberately has no `rescue_plans` row to point to — phase 5 writes nothing when zero candidates qualify. Keying by the zone alert instead means every outcome, including "none", has somewhere to attach its explanation; `outcome` (`full`/`partial`/`none`) on the row itself, not a join through `rescuePlanId`, is what tells the console and BR-59's fingerprint check which of the three cases this is.
