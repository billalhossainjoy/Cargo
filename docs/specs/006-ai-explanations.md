# 006. AI explanations

- Status: implemented
- Requirements: R-5 (AI assists, never decides safety), R-12 (local AI, no paid key), BR-39, BR-40, BR-57 to BR-59; reads BR-26/BR-27 (safety/fit checks), BR-30/BR-54 (ranking), and BR-32 (critical/partial) from phase 5; writes to the audit trail per BR-38
- Approved by / date: owner, 2026-12-26

## Goal

Once phase 5 has generated a zone's rescue-plan result — full, partial, or none — use a locally run model to add a short, human-readable explanation of it (BR-39, BR-57, BR-58), without ever slowing down or blocking plan generation or (later) approval (BR-40, R-5), and without calling the model again for a result that hasn't meaningfully changed (BR-59).

## Scope

In:
- Running Ollama locally, added to Docker Compose, with no paid API key (R-12).
- Picking the model by a short speed test on the development machine (BR-39) — a technical choice recorded in [decisions/](.) once made, not a business rule.
- One explanation per affected zone alert's rescue-plan result (BR-57) — not one per case — covering all three outcomes (BR-58): a full plan (why it ranks first), a partial plan (the shortfall), or a critical zone with no feasible plan at all (why nothing qualified).
- Regenerating an explanation only when that zone alert's result changes in a way that would change what it says; reusing the existing text otherwise, with no model call on an unchanged sweep tick (BR-59).
- Validating the model's output against a Zod schema before showing it; treating invalid output the same as "unavailable" (BR-40).
- A 30-second timeout and an "Ollama is down" check, both showing "explanation unavailable" rather than waiting or failing the request (BR-40).
- Writing each newly generated explanation's text to the audit trail (BR-38).
- Console: showing the explanation (or its pending/unavailable state) against its zone alert's rescue-plan block in the Emergency Cases view, read-only.

Out:
- Any change to how plans are generated, ranked, or recomputed (phase 5) — the AI never decides temperature, capacity, ranking, or critical/partial status (R-5).
- Dispatcher approve/reject/override (phase 7) — BR-40 requires that approval never wait for AI either, but no approval code exists yet to touch; this phase only has to not introduce anything synchronous that a future approval step would have to wait on.
- Any new booking, trip, or rescue-plan status.
- Authentication.

## Behaviour

- **Model choice (BR-39).** A short speed test on the development machine (GeForce GT 1030, 4 GB; 15 GB RAM — see [implementation-plan.md](../implementation-plan.md#risks)) picks the Ollama model actually used. Recorded as a decision once run, not assumed here.
- **Unit explained (BR-57).** Explanations are keyed by `zone_alert_id`, the same unit phase 5's rescue plans are keyed by (one `current` `rescue_plans` row per open `cooling_failure` zone alert). A case with two open cooling-failure zone alerts gets two independent explanations, never one combined for the case.
- **All three outcomes (BR-58).** Every time the rescue sweep (decision 010) evaluates a zone alert, its result is one of: a full plan (`fullyCovered = true`), a partial plan (`fullyCovered = false` with at least one leg), or no plan at all (no candidate qualified, BR-32 — phase 5 produces no `rescue_plans` row in this case). All three get an explanation grounded in the real figures the engine actually computed for that attempt — stranded pallet count, remaining spoilage minutes, the plan's reach time/truck count/late flag for a full or partial result, or, for no result at all, that no candidate satisfied the BR-26/BR-53 detour-safety check or the BR-23/BR-27 spoilage-fit check within the time available. The model is never asked to invent a reason beyond what was actually computed.
- **Regeneration policy (BR-59).** The rescue sweep retries a critical/partial zone alert every tick (decision 010), which can reproduce the same result over and over. Before calling Ollama, the new result is compared with the last one explained for that zone alert: fully-covered flips, truck count changes, the set of trucks/legs changes, or the late flag flips all count as meaningful; an unchanged result (including the "no plan at all" outcome repeating) reuses the existing explanation and does not call the model again. A fresh full-plan explanation is also generated once if a zone alert had already been explained while partial/critical and is now fully covered, and vice versa.
- **Timeout and availability (BR-40).** The model is called with a 30-second timeout. If it does not respond in time, if Ollama cannot be reached, or if its output fails the Zod schema (below), the console shows "explanation unavailable" for that zone alert's current result. A result that arrives after the zone alert's rescue-plan result has already changed meaningfully (per BR-59) is discarded rather than shown against a stale result.
- **Output shape.** The model's raw output is parsed and validated against a Zod schema (e.g. `{ summary: string, reason: string }`, `reason` covering the ranking, shortfall, or no-candidate explanation depending on the outcome) before being stored or shown; anything that fails parsing or validation is treated as unavailable, never shown partially or repaired.
- **Audit (BR-38).** Each newly generated (not reused) explanation is written to the audit trail as its own entry, against the zone alert and, where one exists, the rescue plan it explains.
- **Never blocking (BR-40, R-5).** Rescue-plan generation and recomputation (phase 5) run and complete exactly as they do today, regardless of AI availability or speed; an explanation attempt is always made after a plan generation attempt already completed, never awaited by the code path that produces or shows the plan itself.

## Data

Proposed (technical proposal, pending approval alongside this spec):

| Table | Columns |
| --- | --- |
| `rescue_plan_explanations` | id, zone_alert_id (references `zone_alerts`, one `current` row per zone alert, same pattern as `rescue_plans`), rescue_plan_id (references `rescue_plans`, nullable — null for the no-feasible-plan outcome), status (`current`, `superseded`), explanation_status (`pending`, `ready`, `unavailable`), summary (nullable), reason (nullable), outcome (`full`, `partial`, `none` — mirrors which BR-58 case this is, since `rescue_plan_id` alone can't distinguish partial from full), model_name, generated_at |

`outcome`/the comparable fields (truck count, late, the set of truck IDs, fully-covered) from the attempt that produced this row are what BR-59's "meaningful change" check compares the next attempt against — read from the row's own `rescue_plan_id`'s plan where one exists, or from `outcome = 'none'` itself when it doesn't.

The model name used (BR-39) is stored on each row so a later change of model doesn't rewrite history.

## API and events

| Endpoint | Behaviour |
| --- | --- |
| `GET /api/emergency-cases/:id/rescue-plans` | Extended: each entry (one per open `cooling_failure` zone alert, per the existing `caseRescuePlanSchema`) gains its current explanation — state (`pending`/`ready`/`unavailable`) and, when `ready`, its summary/reason text. |

Events published: a new event (e.g. `rescue-plan-explanation`) when a zone alert's explanation becomes `ready` or `unavailable`, over the existing `GET /api/events` ([decision 003](../decisions/003-live-updates.md)) — the same pattern phase 5 used for `rescue-plan`. No event is published when a sweep tick reuses an existing explanation unchanged (BR-59) — nothing visible has changed.

## Failure cases

- Ollama is unreachable: "explanation unavailable" for that zone alert's current result; no retry blocks anything else.
- The model takes longer than 30 seconds: the wait is abandoned at 30 seconds and "explanation unavailable" is shown; a late result that arrives afterward is discarded.
- The model's output doesn't parse as the expected shape: treated as unavailable, not shown garbled or partially.
- The zone alert's result changes meaningfully (BR-59) while an explanation attempt for the previous result is still in flight: the stale result, if it arrives, is discarded rather than attached to the wrong result.
- A zone alert's cooling failure recovers or its case closes while critical/unexplained: no further explanation attempts are made for it (mirrors phase 5's own stop condition).

## Acceptance criteria

- [x] Given a zone alert's rescue-plan result is full, partial, or none, when explanation generation runs, then the model is called with only the real figures the engine computed for that attempt (BR-39, BR-57, BR-58), and its output is validated against the Zod schema before being shown (BR-40). — `rescue-explanation.test.ts`, `rescue-explanation.ollama.test.ts`. Prompt wording is only partly asserted (the partial-plan shortfall).
- [x] Given a critical zone alert with no feasible plan at all, when explanation generation runs, then it still produces an explanation grounded in why no candidate qualified (BR-58) — not skipped for lack of a `rescue_plans` row. — `rescue-explanation.test.ts`.
- [x] Given Ollama is down or unreachable, when an explanation is requested, then the console shows "explanation unavailable" and plan generation/display is unaffected (BR-40). — `rescue-explanation.ollama.test.ts`, `rescue-explanation.test.ts`. The console's own rendering was not opened in a browser.
- [x] Given the model takes longer than 30 seconds, when the timeout elapses, then the console shows "explanation unavailable" rather than continuing to wait (BR-40). — `rescue-explanation.ollama.test.ts`, with a short timeout; the 30-second value itself is not asserted.
- [x] Given the model returns output that fails Zod validation, when checked, then it is treated as unavailable, not shown (BR-40). — `rescue-explanation.ollama.test.ts`.
- [x] Given a successful explanation, when generated, then its text is written to the audit trail (BR-38). — `rescue-explanation.test.ts`.
- [x] Given a critical zone alert's result is unchanged from one sweep tick to the next, when the sweep runs, then the existing explanation is reused and Ollama is not called again (BR-59). — `rescue-explanation.test.ts`, on a full plan.
- [x] Given a zone alert's result changes meaningfully (fully-covered flips, truck count or the truck set changes, or the late flag flips), when the sweep runs, then a new explanation is generated for it (BR-59). — `rescue-explanation.test.ts`, on partial to full; a truck-set or late-flag change alone has no test.
- [x] `pnpm lint` and `pnpm typecheck` pass for the whole workspace; automated tests cover all three outcomes, the timeout, the down-Ollama case, invalid-output handling, the reuse-vs-regenerate comparison, and the audit entry, without depending on a real model response (a fake/stubbed Ollama client). — Lint and type check pass. The full test run has two intermittent failures in booking and alerts tests (see [tasks.md](../tasks.md)).

## Open questions

Q-75 to Q-77 came up while building and are listed in [open-questions.md](../open-questions.md). Q-72 to Q-74 are answered (BR-57 to BR-59).
