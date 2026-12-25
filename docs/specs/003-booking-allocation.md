# 003. Booking, allocation, and idempotency

- Status: approved
- Requirements: R-1 to R-3, BR-8 to BR-16, BR-38 (audit writes for bookings/rejections)
- Approved by / date: owner, 2026-12-26

## Goal

Let suppliers book temperature-matched pallet slots on scheduled trips, with no overselling or partial saves under concurrent load, and with retried requests taking effect once (R-1, R-2, R-3).

## Scope

In:
- Booking creation: validation, truck/trip selection, splitting, all-or-nothing save (BR-8 to BR-11, BR-13).
- Cancellation of a booking, as a whole, before departure (BR-14).
- Idempotency keys for booking and cancel requests, backed by PostgreSQL (BR-15, [decision 002](../decisions/002-consistency-and-audit.md)).
- Audit entries for confirmed bookings and rejections (BR-38).
- Events for booking confirmation, rejection, and cancellation, and for the resulting change in a trip's free slots, over the existing SSE channel ([decision 003](../decisions/003-live-updates.md)).
- Console view of bookings, and a surge test case in the ERP simulator (R-8, R-9, BR-16).
- ERP simulator in the client: single bookings, surges, retries (implementation plan, phase 3).

Out:
- Multi-hop or connecting itineraries across more than one trip to reach a hub with no direct trip. Nothing in the requirements describes this; BR-4 defines a trip as a direct run, so booking matches only trips whose origin and destination equal the request's hubs.
- Automatic, time-based progression of a trip's own status (e.g. scheduled → in transit as its `departs_at` passes). A booking's status still follows its trip's status when that status is changed through the existing manual action (decision 006); only the automatic driver behind the trip's own status is deferred.
- Partial cancellation of a split booking (Q-52).
- Alerts, Emergency (phase 4).
- Rescue Planner (phase 5).
- Dispatcher decisions and the audit/history console view (phase 7).
- IoT simulator (phase 4).
- Authentication.

## Behaviour

- A booking request holds customer name, one temperature class, pallet count, origin hub, destination hub, latest acceptable arrival, and an ERP order reference (BR-8).
- A candidate trip is scheduled, has not departed, runs directly from the request's origin hub to its destination hub, and has a zone of the requested temperature class (BR-3, BR-4, BR-13).
- Among candidate trips with enough free slots in the matching zone for the whole request, the platform picks the one arriving earliest within the deadline, then the one with the fewest free slots remaining in the matching zone after this allocation (the "fullest"); if still tied, the lower trip ID (BR-9).
- If no single trip's matching zone has room for the whole request, the booking is split across the fewest trips/trucks that together cover it; each part is chosen the same way (earliest arrival within deadline, then fewest free slots remaining, then lower trip ID) from the remaining candidates, and each part's trip meets the deadline on its own (BR-10).
- The whole booking — one trip's allocation, or every part of a split — is saved in one transaction with row locks in a fixed order and a database capacity check; any failure rolls back the entire booking (R-2, BR-10, [decision 002](../decisions/002-consistency-and-audit.md)).
- A booking that is saved is confirmed; one that cannot be (no candidate trip fits the deadline, or no combination of trips has enough combined free slots) is rejected with a reason. Both are decided immediately (BR-11).
- A confirmed booking starts "confirmed". It moves to "in transit" when the first of its allocated trips' status is set to "in transit" through the existing manual trip status-change action (decision 006), in the same transaction as that status change. It moves to "delivered" once every one of its allocated trips' status is "completed" (BR-12).
- Only scheduled trips that have not departed accept new bookings (BR-13).
- Cancelling a booking is all-or-nothing for the whole booking, including every part of a split: it is allowed only while none of its allocated trips has departed, and frees all reserved capacity atomically. If any allocated trip has already departed, cancellation of the whole booking is blocked — there is no partial cancellation (BR-14).
- Every booking and cancel request carries an idempotency key. The same key with the same request content returns the original result (including a rejection), without re-running the booking logic. The same key with different content is an error. A key not reused within 24 hours of its first use no longer matches anything (BR-15, R-3).
- A confirmed booking and a rejection are each written to the audit table in the same transaction as the decision, under the "booking" or "rejection" category (BR-38).
- A confirmed booking, a rejection, and a cancellation each publish an event, as does the resulting free-slot count for every trip/zone touched, over the existing SSE channel (R-13, [decision 003](../decisions/003-live-updates.md)).
- The ERP simulator, in the client, can place a single booking, fire a batch of concurrent requests against the same (or near-exhausted) capacity, and retry a request with the same idempotency key (R-9, BR-16).

## Data

Proposed tables (technical proposal, pending approval alongside this spec):

| Table | Columns |
| --- | --- |
| `bookings` | id, customer_name, temperature_class_id, pallet_count, origin_hub_id, destination_hub_id, latest_arrival_at, erp_order_reference, status, created_at, cancelled_at |
| `booking_allocations` | id, booking_id, trip_id, zone_id, pallet_count |
| `trip_zone_capacity` | trip_id, zone_id, slot_count (copied from the zone at trip creation), booked_slots — `CHECK (booked_slots >= 0 AND booked_slots <= slot_count)` |
| `idempotency_keys` | id, key, request_hash, response_status, response_body, created_at — unique constraint on `key` |

`trip_zone_capacity` replaces phase 2's assumption of zero bookings when computing a trip's free slots: free slots for a trip/zone is `slot_count - booked_slots`. A row is added for every (trip, zone-of-its-truck) pair; a migration backfills one for every trip seeded in phase 2. `booked_slots` is updated inside the same transaction as the `booking_allocations` insert/delete, under a row lock on the `trip_zone_capacity` row, in a fixed order (by trip_id, then zone_id) when a booking touches more than one.

A booking's status is one of `confirmed`, `in_transit`, `delivered`, `cancelled` (BR-12). `PATCH /api/trips/:id/status` ([decision 006](../decisions/006-manual-status-change-foundation.md)) is extended: in the same transaction as the trip's status write, any `confirmed` booking with an allocation on that trip moves to `in_transit` when the trip becomes `in transit`, and any `in_transit` booking with every one of its allocated trips now `completed` moves to `delivered`.

## API and events

| Endpoint | Behaviour |
| --- | --- |
| `POST /api/bookings` | Creates a booking. Requires an `Idempotency-Key` header. Returns the confirmed booking (with its allocations) or a rejection with a reason. |
| `POST /api/bookings/:id/cancel` | Cancels a booking as a whole. Requires an `Idempotency-Key` header. |
| `GET /api/bookings` | Lists bookings, for the console. |

Events published: `booking.confirmed`, `booking.rejected`, `booking.cancelled`, and the existing trip/zone free-slot update, over `GET /api/events` ([decision 003](../decisions/003-live-updates.md)).

## Failure cases

- Same idempotency key, same request content, repeated: returns the original result again, with no second allocation or audit entry.
- Same idempotency key, different request content: rejected as an error; nothing is booked.
- Idempotency key older than 24 hours reused: treated as a new request.
- Concurrent requests exceeding the remaining capacity of a trip/zone: exactly as many succeed as the capacity allows; the rest are rejected with a reason; every request gets an answer (BR-16).
- Cancelling a booking where any of its allocated trips (one part, or any part of a split) has already departed: rejected — the whole booking is blocked, not just that part.
- Cancelling an already-cancelled booking: rejected.
- Booking request for a temperature class with no matching zone on any candidate trip: rejected with a reason.

## Acceptance criteria

- [x] Given a request within a single trip's free capacity and deadline, when it is booked, then it is confirmed immediately, an audit entry and a confirmation event are written, and the trip's free slots drop by the booked amount. Verified by `booking-routes.test.ts` and a manual curl smoke test against the running dev stack.
- [x] Given a request that no single trip can fit but two trips together can, when it is booked, then it is split across the fewest trips covering it, saved in one transaction, and every part meets the deadline. Verified by `booking-routes.test.ts`, `booking-selection.test.ts`, and a manual curl smoke test.
- [x] Given a request that cannot be satisfied even split across every candidate trip, when it is booked, then it is rejected with a reason, no slots are consumed, and a rejection audit entry is written. Verified by `booking-routes.test.ts` and `booking-selection.test.ts`.
- [x] Given 500 concurrent booking requests against 50 remaining slots, when they are sent, then exactly 50 pallets' worth are confirmed, none are oversold, none are partly saved, and every request receives an answer (BR-16). Verified by `booking-surge.test.ts` against the real test database.
- [x] Given a booking request repeated with the same idempotency key and the same content, when it is retried, then the original result is returned and nothing is booked a second time. Verified by `booking-routes.test.ts` and a manual curl smoke test.
- [x] Given a booking request repeated with the same idempotency key but different content, when it is retried, then it is rejected as an error. Verified by `booking-routes.test.ts` and a manual curl smoke test.
- [x] Given a confirmed booking whose trip has not departed, when it is cancelled, then its slots are freed and a cancellation event is published. Verified by `booking-cancel.test.ts` and a manual curl smoke test.
- [x] Given a confirmed booking with a part on an already-departed trip, when cancellation is attempted, then the whole booking is rejected, including any still-undeparted part. Verified by `booking-cancel.test.ts`.
- [x] Given a confirmed booking's trip is set to "in transit" via the manual status-change action, when that happens, then the booking moves to "in transit" in the same transaction. Verified by `booking-status-link.test.ts`.
- [x] Given every one of a booking's allocated trips is set to "completed", when the last one is set, then the booking moves to "delivered". Verified by `booking-status-link.test.ts`, including the split-booking case where it waits for every part.
- [x] `pnpm lint` and `pnpm typecheck` pass for the whole workspace; automated tests cover selection, splitting, the surge test, idempotency replay, cancellation, and the booking/trip status link. The console's own rendering of the Bookings page and the ERP simulator's controls is verified by code review and the typechecked build, not by opening it in an actual browser — no browser tool was available in this session, consistent with phase 2's T9.

## Open questions

None. Q-51, Q-52, and Q-53 are answered — see [requirements.md](../requirements.md#booking) (BR-9, BR-12, BR-14) and [open-questions.md](../open-questions.md).
