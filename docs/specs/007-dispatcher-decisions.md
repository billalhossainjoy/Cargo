# 007. Dispatcher decisions

- Status: implemented
- Requirements: R-6, R-7, R-8, R-13, G-1, BR-31 to BR-38, BR-49, BR-56, BR-60 to BR-83
- Approved by / date: owner, 2026-12-26

## Goal

Let a dispatcher approve, reject or override a rescue so that, of competing decisions on the same cargo, only one takes effect, and the history stays trustworthy (R-6, R-7, business problem 4).

## Scope

In:
- Approve, reject and override decisions (BR-34).
- Re-checking capacity and temperature at approval (BR-31).
- First decision wins; a later dispatcher sees who decided, what and when (BR-36, R-6).
- Marking a booking at risk or lost (BR-32, BR-56).
- Audit of decisions and losing attempts (BR-38), a conflict view and an audit history view (R-8, implementation plan phase 7).

Out:
- Login, roles, or proof of identity (R-10, BR-37).
- New booking or trip statuses (BR-56).
- Any AI part in a decision (BR-39, BR-40, R-5).

## Behaviour

### Deciding

- **Approval is required.** No rescue happens without a dispatcher's approval (BR-33). A proposed plan reserves nothing (BR-31).
- **What is decided.** The current rescue plan of one cooling-failure zone alert (BR-51, spec 005), or a manual override for it (BR-70).
- **Dispatcher.** The name is picked from the seeded list (BR-37). Dispatchers and operations managers have the same actions.
- **One winner.** Only one of competing decisions takes effect (R-6). A decision is final; a change needs a new plan (BR-36). A later dispatcher sees who decided, what, and when.
- **Staleness.** A plan has a version that changes only when its result changes meaningfully, and it is checked before approval (BR-66). "Meaningfully" is read as in BR-59: covered flips, truck count, the set of trucks or legs, or the late flag.

### Approving

- **Re-check.** Capacity, temperature (BR-31) and time constraints (BR-67) are checked again. On failure nothing moves and a new plan is made.
- **Time constraints** are the spoilage limit (BR-27) and the rescue truck's existing bookings' deadlines (BR-26). The stranded cargo arriving late is still allowed and flagged (BR-29).
- **Reason.** Standard approval needs none (BR-67).
- **Pallets.** Earliest booking deadline first, then lower booking ID; a booking may be split (BR-64). Legs are filled soonest reach first (spec 005 splitting).
- **Effect.** `booking_allocations` rows and slot counts move to the rescue truck's trip and zone; booking and trip statuses do not change (BR-56). The rescue applies completely or not at all (BR-28).
- **Rescue trips.** A standby truck gets a dedicated trip to the cargo's destination (BR-61). Departure and predicted arrival are updated, and free slots stay bookable, and bookings on the trip cancellable, until it is marked in transit (BR-62, BR-82).
- **Times.** Departure is the approval time and arrival is the plan's delivery time (BR-79). A truck already in transit has departed, so only its predicted arrival changes. An override with no plan uses spec 005's delivery-time formula.
- **Dedicated trip.** Customers cannot book it. While on it the truck is not standby; after it completes, the truck is standby at the destination hub (BR-80).
- **Cancellation.** A booking with rescued cargo cannot be cancelled (BR-63).
- **Partial.** A partial plan may be approved (BR-32); plans are then recomputed for the remaining pallets (BR-65).

### Override and reject

- **Override.** The dispatcher picks trucks and pallet quantities, may rescue only part, and may do so with no automatic plan (BR-70).
- **Trucks.** Healthy trucks to the same destination, or eligible (empty, BR-25) standby trucks (BR-69).
- **Healthy.** No broken-down trip and no failed zone on the truck, and no warning or "no signal" on the zone receiving the cargo. Automatic plans follow the same rule, which changes spec 005's candidate filter (BR-78).
- **Limits.** Only the spoilage limit can be broken, with a written reason (BR-35, BR-68). Capacity, temperature, vehicle eligibility and existing customers' deadlines cannot.
- **Reject.** Needs a reason (BR-34). The plan is suppressed until its result changes meaningfully; override stays available (BR-71).

### Ending a rescue

- A rescue ends when the transfer is confirmed and all its rescue trips are completed (BR-60). A dispatcher confirms the transfer once per rescue truck (BR-77). Until the rescue ends its case cannot be closed (BR-49).

### Risk status

- Only a dispatcher changes it (BR-32), only for bookings with affected cargo in a failed zone (BR-72).
- `normal` and `at_risk` can change both ways; `lost` is final. Every change needs a reason (BR-73).
- Lost pallets leave rescue planning and keep their occupied capacity; `at_risk` changes nothing in planning (BR-74).
- The status is set per allocation; a booking shows the worst of its allocations: `lost`, then `at_risk`, then `normal` (BR-81).
- A booking with any lost pallets never moves to delivered (BR-83).

### Records and console

- Decisions and losing attempts are audited and kept (BR-38), in the same transaction as the change (decision 002).
- Rejected concurrent attempts are shown with dispatcher, time and conflict reason; a simulator button submits two competing decisions at once (BR-75).
- The audit history lists all entries, filtered by case and category, with expandable details, times and dispatcher names (BR-76).
- A decision never waits for an AI explanation (BR-40).

## Data

Technical proposal, pending approval with this spec.

| Table | Change |
| --- | --- |
| `rescue_states` (new) | zone_alert_id, version (BR-66; decision 002), result_key (the current plan result, so an unchanged recompute keeps it) |
| `rescue_decisions` (new) | id, zone_alert_id, rescue_plan_id (null for an override with no plan), action (`approve`, `reject`, `override`), outcome (`applied`, `lost_race`), dispatcher_name, reason, conflict_reason, seen_version, decided_at |
| `rescue_legs` (new) | decision_id, truck, trip, zone, pallets, `transfer_confirmed_at`, `transfer_confirmed_by` (BR-77) |
| `rescue_plans` | `rejected_at` (BR-71) |
| `booking_allocations` | `risk_status`: `normal` (default), `at_risk`, `lost` (BR-81; this is where BR-56's status is stored, the booking's value is computed from it); `rescue_leg_id` (BR-63) |
| `trips` | `is_rescue_trip`, excluded from booking (BR-80); `rescue_assigned`, bookable until in transit (BR-82) |
| `audit_entries` | `case_id`, for the case filter (BR-76); entries written before this migration have none |

Decisions lock rows in a fixed order and rely on the existing capacity check constraint (decision 002).

## API and events

Technical proposal. Request and response shapes are Zod types in `packages/shared`.

| Endpoint | Behaviour |
| --- | --- |
| `POST /api/zone-alerts/:id/approve` | Approves the plan version sent (BR-31, BR-66) |
| `POST /api/zone-alerts/:id/reject` | BR-34, BR-71 |
| `POST /api/zone-alerts/:id/override` | BR-68 to BR-70 |
| `POST /api/rescue-legs/:id/confirm-transfer` | BR-77 |
| `POST /api/booking-allocations/:id/risk-status` | BR-72, BR-73 |
| `GET /api/zone-alerts/:id/override-candidates` | Trucks an override may choose (BR-69, BR-78) |
| `GET /api/dispatcher-conflicts` | Losing attempts (BR-75) |
| `GET /api/audit-entries` | Filters by case and category (BR-76) |

A decision that loses answers 409 with the winning decision (BR-36). Changes publish events over `GET /api/events` (R-13, decision 003).

## Failure cases

- The plan or version the dispatcher saw has already been decided: no change, the losing attempt is audited, the dispatcher is shown the winner (BR-36, BR-38).
- Capacity or temperature fails at approval: nothing moves, a new plan is made (BR-31).
- Any part of a split rescue fails: the whole rescue is rolled back (BR-28).
- Override onto a wrong temperature class or without enough capacity: rejected (BR-35).
- Spoilage-limit override without a written reason: rejected (BR-67).
- Override that breaks an existing customer's deadline or uses an ineligible truck: rejected, with or without a reason (BR-68).

## Acceptance criteria

- [x] Given competing decisions on the same plan at the same moment, then exactly one takes effect, at most one rescue is applied, and each other attempt is told who decided, what and when (R-6, BR-36).
- [x] Given those attempts, then the audit trail holds the decision and each losing attempt, and the console lists them (BR-38, BR-75).
- [x] Given a leg's slots were taken after planning, when approved, then nothing moves and a new plan is made (BR-31).
- [x] Given a split rescue where one leg fails, then no allocation or capacity row changes (BR-28).
- [x] Given a plan recomputed with the same result, then the dispatcher's version is still accepted; given a changed result, it is refused (BR-66).
- [x] Given several bookings in the stranded zone, then pallets move by earliest deadline, then lower booking ID (BR-64).
- [x] Given an override breaking class, capacity, eligibility or an existing deadline, then it is refused even with a reason (BR-68).
- [x] Given an override past the spoilage limit, then it is accepted only with a written reason (BR-67).
- [x] Given a partial override with no automatic plan, then the chosen pallets move and the rest are planned again (BR-65, BR-70).
- [x] Given a rejection without a reason, then it is refused; with one, the same result is not offered again until it changes (BR-34, BR-71).
- [x] Given an approved rescue on a standby truck, then a trip to the cargo's destination exists for it (BR-61).
- [x] Given rescued cargo, then its booking cannot be cancelled, and booking and trip statuses were not changed by approval (BR-56, BR-63).
- [x] Given a rescue not yet ended, then its case cannot be closed (BR-49, BR-60).
- [x] Given a lost booking, then its status cannot change again, its pallets are not planned, and its capacity is not released (BR-73, BR-74).
- [x] Given a truck that is unhealthy under BR-78, then neither an automatic plan nor an override uses it.
- [x] Given each rescue truck's transfer is confirmed by a dispatcher and every rescue trip is completed, then the rescue has ended (BR-60, BR-77).
- [x] Given an approval, then the rescue trip's times follow BR-79.
- [x] Given a dedicated rescue trip, then a booking request cannot use it, and after completion its truck is standby at the destination (BR-80).
- [x] Given a booking with allocations of different risk, then it shows the worst (BR-81).
- [x] Given a risk change without a reason, or for a booking with no cargo in a failed zone, then it is refused (BR-72, BR-73).
- [x] Given a booking with lost pallets, when its trips complete, then it does not become delivered (BR-83).
- [x] Given audit entries, then they can be filtered by case and category (BR-76).
- [x] Tests run against a real PostgreSQL; `pnpm test`, `pnpm typecheck` and `pnpm lint` pass.

Checked by `apps/api/tests/integration/dispatcher-decisions.test.ts` and the earlier suites. The console pages were loaded in headless Chrome; the decision controls have not been clicked through in a browser.

## Open questions

None. Q-78 to Q-100 are answered (BR-60 to BR-81).
