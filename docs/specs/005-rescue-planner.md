# 005. Rescue planner (fixed rules only)

- Status: approved
- Requirements: R-4 (finding trucks — the half deferred by phase 4), R-5 (fixed rules only; AI explanation is phase 6), BR-23 to BR-32, BR-51 to BR-56
- Approved by / date: owner, 2026-12-26

## Goal

Given a zone whose cooling failure is declared, generate and rank safe candidate rescue plans — using only deterministic rules, never AI judgment (R-5) — so a dispatcher can see, within a minute of the failure being declared, which trucks could carry the stranded cargo onward without endangering or delaying anyone else's (G-2, BR-26).

## Scope

In:
- Estimating a stranded truck's position from its schedule and the seeded hub drive times, with no GPS (BR-24).
- Generating a plan only for cargo in a zone whose alert has escalated to a declared cooling failure — never for a plain warning, and never for a breakdown alone with cooling still fine (BR-51).
- Finding candidate rescue trucks: scheduled/in-transit trucks with a free slot in a matching-class zone heading to the cargo's destination hub, and empty standby trucks at any hub (BR-25).
- Computing a candidate's drive time to the stranded cargo by interpolating along the stranded truck's own leg using hub drive times (BR-24, BR-52).
- Excluding any candidate whose detour would move or delay one of its own existing bookings past that booking's own latest acceptable arrival; a scheduled candidate may depart early to absorb the detour instead (BR-26, BR-53).
- Checking that drive time to the cargo plus the 20-minute (configurable) transfer fits within the zone's remaining spoilage time (BR-23, BR-27).
- Splitting a rescue across the fewest trucks needed when no single truck has room, applied all-or-nothing (BR-28).
- Allowing a plan that delivers after the cargo's original latest acceptable arrival, flagged to the dispatcher (BR-29).
- Ranking full plans: soonest to reach the cargo, then fewest trucks, then on-time delivery, then lower truck ID (BR-30, BR-54).
- Representing a plan as a proposal only — it reserves no capacity or slot (BR-31's proposing half; re-checking at approval is phase 7).
- Marking a zone's cargo critical when no full safe plan exists, generating the best partial plan where one is possible, and recomputing on a periodic sweep as trucks change (BR-32, BR-55).
- Console: showing generated plans (and critical/partial status) against their emergency case, read-only — approving, rejecting, or overriding one is phase 7.

Out:
- Dispatcher approve/reject/override of a plan, the re-check-at-approval step, conflicting simultaneous decisions, and the decision/audit history view (BR-31's approval half, BR-33 to BR-37) — phase 7.
- Marking a booking "at risk" or "lost" (BR-32) and its `riskStatus` column — phase 7 (BR-56).
- AI explanation of a case or why a plan ranks first (BR-39, BR-40) — phase 6.
- Any change to `bookings.status` or `trips.status` — a rescue, proposed or approved, never introduces or changes either; an approved rescue (phase 7) only moves `booking_allocations` rows (BR-56).
- Authentication.

## Behaviour

- **Trigger (BR-51).** Rescue planning runs only for a `zone_alerts` row that is an open `cooling_failure` (phase 4). It never runs for a plain `warning`, and never for a `broken_down` trip whose zones are all still `ok` — that case relies on the dispatcher's resolve-breakdown action (BR-48) instead, with no transfer. When a truck is `broken_down` and only some of its zones are failing, only the failing zone's cargo gets a plan.
- **Position and drive time (BR-24, BR-52).** The stranded truck's position is estimated as a fraction along its current trip's own leg: elapsed = (now − `departsAt`) ÷ (`arrivesAt` − `departsAt`), clamped to [0, 1]. A candidate's drive time to the cargo is the hub drive time from the candidate's own position (its hub, if scheduled-not-yet-departed or standby; if in transit, its own remaining time to its own next hub, plus that hub's drive time onward) to the stranded trip's origin hub, plus `elapsed` × the stranded trip's own origin→destination drive time. Because a booking can only ever be allocated to a trip whose origin and destination exactly match the booking's own (`booking.rules.ts`), the stranded trip's destination hub is always the cargo's own destination — so after transfer, the cargo's remaining journey is always the *same* leg's remaining distance: (1 − `elapsed`) × that leg's drive time, continuing to that same hub, never a different one.
- **Candidates (BR-25, BR-3).** (a) A scheduled or in-transit trip — other than the stranded truck's own — with a free slot in a zone of the cargo's exact temperature class, whose destination hub is the stranded trip's destination hub (true of every eligible trip, given the matching rule above). (b) An empty standby truck (`trucks.standbyHubId` not null) with a zone of the cargo's exact class, at any hub. A truck that is itself `broken_down` is excluded by BR-25's list not naming that status.
- **Safety check (BR-26, BR-53).** A type-(a) candidate's detour must never move any of its own `booking_allocations` to a different trip/zone, and must never push any of its own allocated bookings' delivery past that booking's own `latestArrivalAt` — not just its trip's originally scheduled `arrivesAt`. A candidate whose trip has not yet departed may leave earlier than `departsAt` to absorb the detour. A candidate that fails this check is excluded from every plan, full or partial.
- **Fit check (BR-23, BR-27).** A leg is only usable while (drive time to the cargo, per BR-52) + the 20-minute (configurable) transfer is less than the zone's remaining spoilage time — the zone's `zone_alerts.openedAt` plus its class's `spoilageLimitMinutes`, minus now (phase 4). Because planning never runs without that clock active (BR-51), this check always has a limit to compare against.
- **Splitting (BR-28).** If no single candidate's free matching slots cover the zone's whole stranded pallet count, candidates are combined, soonest-reach-time first, each taking as many pallets as its free slots allow, until covered — the fewest trucks needed, applied completely or not at all (the same shape as a split booking, BR-10).
- **Late flag (BR-29).** A leg or plan whose cargo would arrive after the zone's bookings' own original `latestArrivalAt` is still produced, but flagged late rather than excluded. Where the zone's stranded cargo spans bookings with different deadlines, every leg is checked against the *earliest* of them (the spec's own wording is singular — "the cargo's original latest acceptable arrival" — and this is the conservative reading); a leg carrying only a later-deadline booking's pallets can end up flagged late even though it beats that specific booking's own deadline. Flagged here as a reading of the rule, not a new one — worth the owner saying so explicitly if a per-booking flag was actually meant.
- **Ranking (BR-30, BR-54).** Among full plans (every one that fully covers the zone's stranded pallets), rank by: soonest to reach the cargo (a split plan's reach time is its slowest leg's, since the cargo isn't fully recovered until every rescue truck involved has arrived); then fewest trucks; then on-time over late; then, if still tied, the lower truck ID (single-truck plan) or lowest truck ID among its legs (split plan).
- **No reservation (BR-31).** Generating or ranking a plan changes no row in `trip_zone_capacity`, `booking_allocations`, `zones`, or `trips`. Two zone alerts' plans may legitimately propose the same free slot or truck at once — nothing here resolves that; phase 7's approval-time re-check does.
- **Critical and partial (BR-32, BR-55).** If no full plan can be built, the zone's cargo is marked critical and dispatchers are alerted; the best partial plan — the combination covering the most pallets reachable within BR-26/BR-27 — is generated if any candidate qualifies at all, otherwise no plan row is produced and the zone simply shows critical with none. A critical zone's plans are recomputed on a periodic sweep (the same mechanism as [decision 008](../decisions/008-no-signal-detection.md)'s no-signal check) so a plan appears as soon as a qualifying truck exists, with no dependency on some other event happening to fire.
- **Statuses unchanged (BR-56).** Nothing here changes `bookings.status` or `trips.status`. An approved rescue (phase 7) is the only thing that will ever move a `booking_allocations` row to a different trip/zone.

## Data

Proposed tables (technical proposal, pending approval alongside this spec):

| Table | Columns |
| --- | --- |
| `rescue_plans` | id, zone_alert_id (references `zone_alerts`), generated_at, status (`current`, `superseded` — a recompute marks the previous row(s) for the same zone alert superseded, kept for the audit trail per BR-38), fully_covered (bool — false means this is the BR-32 partial/critical plan), reach_minutes (the slowest leg's drive time to the cargo), truck_count, late (bool — any leg's delivery after the cargo's original `latestArrivalAt`) |
| `rescue_plan_legs` | id, rescue_plan_id (references `rescue_plans`), truck_id, trip_id (nullable — null for a standby candidate, which has none yet), zone_id (the rescue truck's zone the cargo moves into), pallet_count, drive_time_minutes (BR-52), delivers_at (`now + drive_time_minutes + transfer_minutes + remaining-leg-minutes` — the same formula for every leg, type (a) or (b): once a candidate has diverted to the interception point, its own original path no longer matters, so this is simpler than first drafted, not a different rule), late (bool, this leg only) |

Both the cargo's own stranded pallet count and a type-(a) candidate's "own bookings" deadline check (BR-26, BR-53) count only `confirmed`/`in_transit` bookings — a cancelled booking's leftover `booking_allocations` row is excluded, the same filter `alerts.repository.ts`'s `findAtRiskBookingIds` already uses for the identical reason.

A partial unique index keeps at most one `current` row per `zone_alert_id` on `rescue_plans`, the same pattern as `emergency_cases`' one-open-per-truck (decision 002).

The 20-minute transfer time (BR-23) and the periodic sweep's interval (BR-55) are configuration values, same mechanism as phase 4's spoilage/threshold config (implementer's choice between an env var and a settings table).

## API and events

| Endpoint | Behaviour |
| --- | --- |
| `GET /api/emergency-cases/:id/rescue-plans` | Lists the current rescue plan(s) (one per open `cooling_failure` zone alert on the case) with their legs, and whether each is full, partial, or critical-with-none. |

Events published: `rescue-plan` (a zone alert's current plan changed — full, partial, or critical-with-none; the console reads `critical`/`plan.fullyCovered` from a refetch rather than the event payload), over `GET /api/events` ([decision 003](../decisions/003-live-updates.md)).

Generation and recomputation both run off one periodic sweep rather than a hook into the alerts module's escalation code path — [decision 010](../decisions/010-rescue-plan-generation-sweep.md).

## Failure cases

- No candidate at all can take any pallets within BR-26/BR-27: the zone is critical, no plan row is produced.
- Some but not all pallets can be covered: a partial plan is produced, `fully_covered = false`, the zone is critical.
- A candidate would need to move or delay one of its own bookings: excluded from every plan, full or partial.
- The zone alert recovers or the case closes while a plan is current: planning stops for it; the existing row(s) are left as history, nothing further is generated.
- Two zone alerts' current plans name the same truck or slot: both are shown as proposed; resolved only at phase 7's approval-time re-check, not here (BR-31).

## Acceptance criteria

- [x] Given a zone alert escalates to a declared cooling failure, when rescue planning runs, then candidate trucks are found per BR-25, filtered by class/capacity (BR-3) and the detour/deadline check (BR-26, BR-53), and checked against the fit-within-spoilage limit (BR-27). — `rescue-generation.test.ts`
- [x] Given a zone alert that hasn't escalated past a plain `warning`, when checked, then no rescue plan is generated for it (BR-51). — `rescue-generation.test.ts`, `rescue-sweep.test.ts`. (A `broken_down` truck with every zone still `ok` has no `cooling_failure` zone alert to begin with, by construction of how phase 4 raises one — BR-51's other half holds structurally, not by a direct test of that exact scenario.)
- [x] Given no single candidate covers the zone's full stranded pallet count but a combination does, when a plan is generated, then it uses the fewest trucks and applies completely or not at all (BR-28). — `rescue-generation.test.ts`
- [x] Given a candidate whose detour would push one of its own bookings past that booking's own latest acceptable arrival, when checked, then it is excluded from every plan (BR-26, BR-53). — `rescue-generation.test.ts`
- [x] Given a plan whose delivery lands after the cargo's original latest acceptable arrival, when generated, then it is produced but flagged late, not excluded (BR-29). — `rescue-generation.test.ts`
- [x] Given multiple full plans, when ranked, then they sort by soonest reach time, then fewest trucks, then on-time before late, then lower truck ID (BR-30, BR-54). — `rescue-generation.test.ts`
- [x] Given no full plan exists, when generation runs, then the zone's cargo is marked critical, dispatchers are alerted via an event, and the best partial plan (if any candidate qualifies) is generated (BR-32). — `rescue-generation.test.ts`
- [x] Given a critical zone, when the periodic sweep runs again, then its plans are recomputed; given a zone whose current plan already fully covers it, the sweep leaves it alone (BR-32, BR-55, decision 010). — `rescue-sweep.test.ts`
- [x] Given any generated plan, when the database is checked afterward, then no capacity, slot, or booking row has been reserved or changed by it (BR-31). — `rescue-generation.test.ts`
- [x] Given `GET /api/emergency-cases/:id/rescue-plans`, when called, then it returns one entry per open `cooling_failure` zone alert on the case, matching the shared `caseRescuePlanSchema` shape exactly. — `rescue-routes.test.ts`
- [x] `pnpm lint` and `pnpm typecheck` pass for the whole workspace; automated tests cover candidate filtering (including an in-transit candidate), the detour/deadline exclusion, the spoilage fit check, splitting, ranking and its tie-break, critical/partial generation, the zero-candidate case, and sweep-triggered generation/recomputation, against a real database (124/124 tests pass). Console rendering (the rescue-plans block in the Emergency Cases view) is verified by code review, the typechecked production build, and the API-level tests above, not by opening it in an actual browser — no browser tool was available in this session, same as phases 2–4.

## Open questions

None. Every open question raised while drafting this spec (Q-44, Q-45, Q-64 to Q-71) is answered — see [requirements.md](../requirements.md#rescue) (BR-51 to BR-56) and [open-questions.md](../open-questions.md).
