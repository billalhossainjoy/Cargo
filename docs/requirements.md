# Requirements

Only statements made or approved by the owner belong here. Gaps go to [open-questions.md](open-questions.md).

Status: business context and interview decisions recorded 2026-12-25.

## Product

A real-time B2B platform where pharmaceutical distributors, seafood exporters, and perishable food suppliers book temperature-controlled pallet slots (for example −20°C frozen or 2–8°C chilled) on refrigerated trucks moving between regional hubs.

Customers do not rent a whole truck. The platform allocates individual pallet slots across active trucks. When a truck breaks down or loses cooling mid-route, the platform organizes an emergency transfer to rescue the cargo.

## Why it matters

The cargo is valuable and spoils. A wrong booking or a slow rescue can mean lost medicine or food. General freight brokers rely heavily on manual phone dispatch. Our advantage is automated slot allocation and fast recovery.

## Goals

- **G-1** Zero spoilage.
- **G-2** Recovery from disruptions in under a minute, measured from the failure being declared to rescue plans being shown.

## Users

- Suppliers and their warehouse/ERP systems: book pallet slots.
- IoT devices on trucks: report temperature readings and breakdowns.
- Dispatchers and operations managers: handle emergencies and approve rescues. Both have the same actions.

## Business problems

1. **Overselling and partly booked shipments.** At peak times, hundreds of warehouse systems try to book the last compatible slots at once. Trucks get oversold, or a shipment is partly booked (6 pallets succeed on Truck A, 4 fail on Truck B), leaving cargo stranded.
2. **Duplicate requests and retry storms.** ERP systems retry timed-out bookings and IoT devices retry temperature alerts. The same shipment gets booked twice and wastes scarce capacity.
3. **Cooling failures and slow triage.** When cooling fails or delays push cargo toward spoilage, dispatchers are flooded with alerts and must find nearby trucks with the right temperature and enough space.
4. **Conflicting dispatcher decisions.** Two managers may approve or override different rescue plans for the same cargo at the same moment, sending two rescue trucks and corrupting the history.

## Core logic

- **R-1 Allocation.** Book temperature-compatible pallet slots. Never exceed capacity, even under heavy concurrent requests.
- **R-2 Atomic booking.** A multi-pallet or split booking is never partly saved. Any failure rolls all of it back.
- **R-3 Idempotency.** A retried booking or IoT alert takes effect only once.
- **R-4 Disruption triage.** Detect cargo at risk and find trucks with a compatible temperature and spare capacity.
- **R-5 Rescue planner.** AI assists. Fixed rules guarantee temperature and capacity safety, never AI judgment.
- **R-6 Dispatcher conflicts.** Of competing approvals or overrides, only one takes effect.
- **R-7 Audit trail.** Every decision is recorded accurately and can be trusted.

## Operations console and simulators

- **R-8** Test and visualize bookings, booking surges, retries, truck failures, rescue plans, and dispatcher conflicts.
- **R-9** Simulate ERP systems and IoT devices. The simulators are part of the React client.

## Scope and delivery

- **R-10** Core logic only: no login, signup, JWT, or roles.
- **R-11** The whole system starts with one Docker command, including migrations and seed data.
- **R-12** AI runs locally with no paid API key.
- **R-13** Live updates.
- **R-14** TypeScript everywhere, on the stack in [AGENTS.md](../AGENTS.md#stack-set-by-the-owner).
- **R-15** All modules are in the first release, built in phase order.

## Modules

Trucks, Booking, Allocation, Emergency, Rescue Planner, Idempotency, Dispatcher, Audit, Simulator (ERP, IoT).

## Business rules

### Trucks, temperature, seed data

- **BR-1** A truck has one or more temperature zones, each with a fixed number of pallet slots.
- **BR-2** Classes are frozen (set point −20°C; out of range when warmer than −18°C) and chilled (2–8°C). They are stored as data so more can be added.
- **BR-3** Cargo goes only into a zone of exactly its class, for bookings and rescues.
- **BR-4** A trip is a direct run from one hub to another with a departure and arrival time. Free slots are counted per trip.
- **BR-5** Trip status: scheduled, in transit, completed, broken down. Zone status: cooling ok or failed.
- **BR-6** Hubs, trucks, and trips come from seed data only. The simulator drives status changes and faults. The one exception is a rescue trip for a standby truck (BR-61).
- **BR-7** Seed data: 4 hubs with generic names, 10 trucks, about 20 trips with times relative to startup (some partly booked), standby trucks, dispatcher names, and hub-to-hub drive times.
  - Exact figures (drive-time minutes, trip offsets, zone slot counts, how many trucks start standby, how many dispatcher names, hub route coverage) are the implementer's choice, as long as they are reasonable, deterministic, internally consistent, and support all required demonstration scenarios (Q-49).
  - Phase 2 seeds every trip at full free capacity. Trips seeded as partly booked wait for phase 3, when real booking and allocation records can exist; no temporary booked-slot counter is added ahead of that (Q-50).

### Booking

- **BR-8** A request holds: customer name, temperature class (one per booking), pallet count, origin hub, destination hub, latest acceptable arrival, ERP order reference.
- **BR-9** The platform chooses the truck: earliest arrival within the deadline, then the fullest truck — measured by fewest free slots remaining in the compatible temperature zone after allocation. If still tied, the lower trip ID wins (Q-51).
- **BR-10** A booking is split only when no single truck has room. It uses the fewest trucks, every part meets the deadline, and it is saved all-or-nothing.
- **BR-11** A booking is confirmed immediately or rejected with a reason.
- **BR-12** Booking status: confirmed, in transit, delivered, cancelled. Rescue-related statuses are open (Q-44). A confirmed booking moves to in transit when the first of its allocated trips departs (via the manual trip status-change mechanism, decision 006), and to delivered once every one of its parts has been delivered. Automated departure and arrival simulation is deferred to a later phase (Q-53).
- **BR-13** Only scheduled trips that have not departed can be booked.
- **BR-14** A booking can be cancelled, as a whole, before departure. This frees its slots. It cannot be modified. For a split booking, cancellation is blocked entirely if any of its allocated trips has already departed; partial cancellation is out of scope. If none have departed, cancelling frees all reserved capacity atomically (Q-52).
- **BR-15** Every request carries an idempotency key. The same key with the same content returns the original result, including a rejection. The same key with different content is an error. Keys are kept for 24 hours.
- **BR-16** Surge test: 500 concurrent requests for 50 remaining slots, with no overselling, no partial booking, and an answer to every request.

### Alerts and emergencies

- **BR-17** IoT devices send a temperature reading per zone every 10 seconds, and breakdown events. Each message has a unique ID.
- **BR-18** The first out-of-range reading raises a warning. 2 minutes continuously out of range is a cooling failure.
- **BR-19** A device silent for 60 seconds raises a "no signal" warning. It does not start a rescue.
- **BR-20** A delay event carries a new arrival time. If a booking's latest arrival will be missed, dispatchers are warned. No automatic rescue.
- **BR-21** Spoilage limit, counted from the first bad reading: chilled 60 minutes, frozen 120 minutes. Configurable. These are demo values, not product safety guidance.
- **BR-22** There is one open emergency case per truck. New alerts join it. Cases are sorted by least time left before spoilage.
- **BR-41** A breakdown event on its own, with temperature still in range, starts no spoilage clock. Only BR-20's delay warning applies, unless a zone also fails to cool (BR-18).
- **BR-42** A plain out-of-range warning (BR-18's first bad reading, before the 2-minute cooling failure threshold) clears itself automatically once the next reading is back in range. A declared cooling failure stays open until a dispatcher closes it, even if cooling later recovers.
- **BR-43** Each zone has its own spoilage clock, started by that zone's own first bad reading (BR-21). A breakdown event does not start or affect any zone's clock by itself.
- **BR-44** A breakdown event (BR-41) joins the truck's one open emergency case (BR-22) like any other alert; it is visible to dispatchers there even though it starts no spoilage clock on its own.
- **BR-45** A delay event (BR-20) does not join the truck's emergency case. It is a separate warning shown against the affected booking/trip, never part of the per-truck case.
- **BR-46** A "no signal" warning (BR-19) clears itself automatically once the device resumes reporting, the same as a plain out-of-range warning (BR-42).
- **BR-47** A dispatcher closes a recovered cooling-failure case (BR-42) through a dedicated action: picking a name from the seeded list (BR-37), with a written reason, and closing the case. The closure is written to the audit trail (BR-38).
- **BR-48** A breakdown fault (BR-41, BR-44) is resolved by its own dispatcher action, separate from closing the case: picking a name from the seeded list (BR-37) with a written reason. Resolving clears every open breakdown fault on the case at once — a truck is simply broken down or not.
- **BR-49** A case (BR-47) can be closed only once every zone alert in it has recovered (back in range) and every breakdown fault in it has been resolved (BR-48). In phase 4 there is no rescue operation yet, so that is the only check; a later phase that adds rescue operations (phase 5, 7) must also require none active before a case can close.
- **BR-50** A delay event (BR-20) carries a unique message ID and gets the same no-second-effect handling as a reading or breakdown event (BR-17, R-3), even though BR-17 only states this for those two.

### Rescue

- **BR-23** Cargo is transferred at the stranded truck. A transfer takes 20 minutes (configurable).
- **BR-24** There is no GPS. The stranded truck's position is estimated from its schedule and the hub drive times.
- **BR-25** Rescue trucks are (a) scheduled or in-transit trucks with free matching slots heading to the same destination, or (b) empty standby trucks at hubs.
- **BR-26** A rescue never moves existing bookings or makes them late.
- **BR-27** Drive time to the cargo plus transfer time must fit within the spoilage limit.
- **BR-28** A rescue may be split across the fewest trucks needed. It applies completely or not at all.
- **BR-29** Delivery after the latest arrival is allowed and flagged to the dispatcher.
- **BR-30** Plans are ranked: soonest to reach the cargo, then fewest trucks, then on-time delivery.
- **BR-31** A proposed plan reserves nothing. Approval re-checks capacity and temperature. If it fails, a new plan is made.
- **BR-32** If no full safe rescue exists, the case becomes critical, dispatchers are alerted, a partial plan may be approved, and the case is re-checked as trucks change. Only a dispatcher marks a booking at risk or lost.
- **BR-51** A rescue plan is generated only for cargo in a zone whose alert has escalated to a declared cooling failure (BR-18) — never for a zone still at the plain-warning stage. A truck that is broken down with every zone still cooling fine (BR-41) needs no rescue plan; the dispatcher's existing resolve-breakdown action (BR-48) is relied on instead, with no transfer. When a broken-down truck has some zones failing and others still fine, only the failing zone's cargo gets a plan — not the truck's whole load (Q-64, Q-65, Q-66).
- **BR-52** A candidate rescue truck's drive time to the stranded truck's estimated position (BR-24) is the drive time from the candidate's own position to the stranded truck's origin hub, plus the fraction of the stranded truck's own leg already elapsed (time since departure ÷ scheduled leg duration), scaled by that leg's drive time. The same method applies symmetrically when the candidate is itself in transit rather than sitting at a hub (Q-67).
- **BR-53** A candidate's own existing bookings are never moved to a different trip/zone and never pushed past their own latest acceptable arrival (BR-26) by the detour. A scheduled candidate that has not yet departed may leave earlier than its planned time to make the detour (Q-45).
- **BR-54** When BR-30's three ranking criteria (reach time, truck count, on-time delivery) all tie between two plans, the plan for the lower truck ID ranks first (Q-69).
- **BR-55** A critical case's rescue plans (BR-32) are recomputed on a periodic sweep, the same mechanism [decision 008](decisions/008-no-signal-detection.md) uses for no-signal detection (Q-70).
- **BR-56** BR-32's dispatcher action to mark a booking at risk or lost is built in phase 7, alongside approve/reject/override (BR-33 to BR-37) — not in phase 5. It sets a separate `riskStatus` on the booking (`normal`, `at_risk`, `lost`), independent of its existing `status` (BR-12). A rescue, proposed or approved, introduces no new booking or trip status: `bookings.status` (confirmed, in transit, delivered, cancelled) and `trips.status` (scheduled, in transit, completed, broken down) are unchanged by this phase; an approved rescue (phase 7) simply moves the cargo's `booking_allocations` rows to the rescue truck's trip/zone (Q-44).

### Dispatcher, audit, AI

- **BR-33** Every rescue needs dispatcher approval.
- **BR-34** A dispatcher can approve, reject (with a reason), or override by choosing trucks.
- **BR-35** Temperature class and capacity can never be overridden. Of the time limits, only the spoilage limit can, with a written reason (BR-68).
- **BR-36** A decision is final. Changes need a new plan. A dispatcher who decides second sees who decided, what, and when.
- **BR-37** The dispatcher picks a name from a seeded list. It is not proof of identity.
- **BR-38** The audit trail records bookings, rejections, alerts, faults, rescue plans, AI text, decisions, and losing attempts. Kept indefinitely in the first release.
- **BR-39** AI only explains: a short summary of the case and why the top plan ranks first. The model is chosen by a speed test on the development machine.
- **BR-40** Plans and approval never wait for AI. After 30 seconds, or if Ollama is down, the console shows "explanation unavailable".
- **BR-57** One AI explanation is generated per affected zone's rescue-plan result (its current `rescue_plans` row), never one combined explanation for a whole emergency case (Q-72).
- **BR-58** An explanation is generated for every rescue-plan outcome, not only a full plan with more than one option to rank: a full plan (explaining why it ranks first, BR-30), a partial plan (explaining the shortfall), and a critical zone with no feasible plan at all (explaining why, from the capacity/safety/fit checks that excluded every candidate, BR-26, BR-27, BR-32) (Q-73).
- **BR-59** An explanation is regenerated only when its zone alert's rescue-plan result changes in a way that would change what the explanation says (for example: fully covered flips, truck count or the set of trucks/legs changes, the late flag flips) — not on every periodic sweep tick (decision 010) that reruns generation but produces the same result. Otherwise the existing explanation is reused; Ollama is not called again for an unchanged result (Q-74).

### Dispatcher decisions

- **BR-60** A rescue ends when its cargo transfer is confirmed and all its rescue trips are completed (Q-78).
- **BR-61** Approving a rescue that uses a standby truck creates a dedicated trip for that truck to the cargo's destination, as an exception to BR-6 (Q-79).
- **BR-62** Approval updates the rescue trip's departure and predicted arrival times. Its remaining capacity stays bookable until actual departure, under the existing booking rules (Q-80).
- **BR-63** Once its rescue is approved, rescued cargo cannot be cancelled (Q-81).
- **BR-64** Pallets are allocated by earliest booking deadline first, then lower booking ID. A booking may be split across rescue trucks (Q-82).
- **BR-65** After a partial approval, rescue plans are recomputed for the pallets still not rescued (Q-83).
- **BR-66** A dispatcher's view becomes stale only when the plan result changes meaningfully. Plans are versioned, and the version is checked again before approval (Q-84).
- **BR-67** Approval is refused if a time constraint is violated, except for an explicit spoilage-limit override with a written reason. A standard approval that meets every constraint needs no reason (Q-85, Q-93).
- **BR-68** An override may break only the spoilage limit. It never breaks capacity, temperature compatibility, vehicle eligibility, or existing customers' delivery deadlines (Q-86).
- **BR-69** An override may use healthy trucks travelling to the same destination, or eligible standby trucks (Q-87).
- **BR-70** In an override the dispatcher selects trucks and pallet quantities. It may rescue only part of the cargo, and may be made when there is no automatic plan. Every mandatory constraint is checked again (Q-88).
- **BR-71** A rejected plan is suppressed until its result changes meaningfully. Manual override stays available (Q-89).
- **BR-72** Only a booking with affected cargo in a failed temperature zone can be classified as at risk or lost (Q-90).
- **BR-73** At risk can return to normal; lost is final. Every manual risk-status change needs a written reason (Q-91).
- **BR-74** Lost pallets are left out of later rescue planning, and their physically occupied capacity is not released automatically. At risk does not change rescue eligibility. Losses are tracked per allocation, so split bookings are accurate (Q-92).
- **BR-75** The console shows rejected concurrent decision attempts with dispatcher, time, and conflict reason. A simulator button submits two competing decisions at once (Q-94).
- **BR-76** The console shows all audit entries, filtered by case and category, with expandable details, timestamps, and dispatcher names where they apply (Q-95).
- **BR-77** A dispatcher confirms the cargo transfer, once per rescue truck (Q-96).
- **BR-78** A truck is unhealthy for a rescue if it has a broken-down trip or any failed zone, or if the zone receiving the cargo has a warning or "no signal". This applies to automatic plans and overrides alike (Q-97).
- **BR-79** On approval a rescue trip's departure is the approval time and its arrival is the plan's delivery time (Q-98).
- **BR-80** Customers cannot book a standby truck's dedicated rescue trip, an exception to BR-62. After the trip completes the truck is standby at the destination hub (Q-99).
- **BR-81** At risk and lost are both tracked per allocation. A booking shows the worst status among its allocations (Q-100).
- **BR-82** A scheduled trip that takes rescue cargo records the approval time as its departure (BR-79), but its spare slots stay bookable, and bookings on it cancellable, until it is marked in transit (Q-101).
- **BR-83** A booking with any lost pallets never moves to delivered; it keeps its status and its lost mark (Q-102).
- **BR-84** A failed zone with no cargo left to rescue shows "nothing left to rescue" and no explanation (Q-77).
- **BR-85** An "unavailable" explanation is not retried while the plan result is unchanged (Q-75).
- **BR-86** The model is asked for at most 300 characters per explanation field; more than 400 is invalid output (Q-76).
