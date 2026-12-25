# Open questions

Nothing here may be assumed. Answer by ID. Answers go into [requirements.md](requirements.md) or a [decision record](decisions/), and the question moves to "Answered".

"Phase" is the first phase of the [implementation plan](implementation-plan.md) that cannot be finished without the answer.

## Open

| ID | Question | Phase |
| --- | --- | --- |

## Answered

| ID | Question | Answer |
| --- | --- | --- |
| Q-1 | Business problem | [Business problems](requirements.md#business-problems) |
| Q-2 | Users and roles | [Users](requirements.md#users); no roles (R-10) |
| Q-3 | Meaning of "console" | Operations console (R-8), with the simulators (R-9) |
| Q-4 | What "Dispatcher" is | People and a module for their decisions |
| Q-5 | Booking request contents | BR-8 |
| Q-6 | Choosing a truck | BR-9 |
| Q-7 | Temperature classes and matching | BR-2, BR-3 |
| Q-8 | Emergency behaviour | BR-17 to BR-32 |
| Q-9 | Ranking rescue plans | BR-30 |
| Q-10 | What must be idempotent | Bookings and IoT alerts (R-3) |
| Q-11 | Audit scope and retention | BR-38 |
| Q-12 | Role of AI and model | BR-39 |
| Q-13 | First release | R-15 |
| Q-14 | Temperature zones per truck | BR-1 |
| Q-15 | Trips and statuses | BR-4, BR-5 |
| Q-16 | How trucks enter the system | BR-6 |
| Q-17 | Seed data | BR-7 |
| Q-18 | Split shipments | BR-10 |
| Q-19 | Confirmation and statuses | BR-11, BR-12 |
| Q-20 | Cancel or change | BR-14 |
| Q-21 | Booking departed trucks | BR-13 |
| Q-22 | Recognising a repeat | BR-15 |
| Q-23 | Repeat behaviour and retention | BR-15 |
| Q-24 | Surge load | BR-16 |
| Q-25 | IoT messages | BR-17 |
| Q-26 | Cooling loss, silence, delays | BR-18 to BR-20 |
| Q-27 | "Under a minute" | G-2 |
| Q-28 | Spoilage limits | BR-21 |
| Q-29 | Grouping alerts | BR-22 |
| Q-30 | "Nearby" trucks | BR-24, BR-27 |
| Q-31 | Transfer place and duration | BR-23 |
| Q-32 | Split rescue, existing bookings | BR-26, BR-28, BR-29 |
| Q-33 | Standby trucks | BR-25 |
| Q-34 | Reserving capacity | BR-31 |
| Q-35 | No safe rescue | BR-32 |
| Q-36 | AI slow or down | BR-40 |
| Q-37 | Human approval | BR-33 |
| Q-38 | Dispatcher actions | BR-34, BR-35 |
| Q-39 | Changing a decision | BR-36 |
| Q-40 | Identity without login | BR-37 |
| Q-41 | Technical proposals | [Decision records](decisions/) |
| Q-47 | Module files | [Decision 001](decisions/001-workspace-and-modules.md) |
| Q-48 | Demonstrating a live change in phase 2 before simulators exist | [Decision 006](decisions/006-manual-status-change-foundation.md) |
| Q-49 | Exact seed data figures | Implementer's choice, if reasonable, deterministic, and internally consistent (BR-7) |
| Q-50 | Partly booked seed trips before the Booking module exists | Phase 2 seeds full capacity; partly booked trips wait for phase 3 (BR-7) |
| Q-51 | BR-9's "fullest truck" tie-break | Fewest free slots remaining in the compatible zone after allocation; then lower trip ID (BR-9) |
| Q-52 | Split booking cancellation when one part's trip has departed | Blocked entirely; no partial cancellation (BR-14) |
| Q-53 | Driving a booking from confirmed to in transit/delivered | Tied to the existing manual trip status-change mechanism in phase 3; automatic departure/arrival simulation deferred (BR-12) |
| Q-42 | A truck breaks down but its cooling still works: what time limit applies to its cargo? | No spoilage clock from breakdown alone; only the delay warning applies (BR-41) |
| Q-43 | Cooling recovers after a warning or a declared failure: what happens to the case? | A plain warning auto-clears; a declared failure needs a dispatcher to close it (BR-42) |
| Q-46 | Does a breakdown affect the spoilage clock of every zone? Do zone failures on one truck keep separate clocks? | Separate clock per zone; a breakdown doesn't affect any zone's clock by itself (BR-43) |
| Q-54 | Does a breakdown event (cooling OK) join the truck's one open emergency case? | Yes (BR-44) |
| Q-55 | Does a delay event join the truck's one open emergency case? | No, it's a separate warning (BR-45) |
| Q-56 | Does a "no signal" warning auto-clear like a plain out-of-range warning? | Yes (BR-46) |
| Q-57 | What closes a recovered cooling-failure case? | A dedicated dispatcher "close case" action, audited, with a written reason (BR-47) |
| Q-58 | Can a case close while something inside it (a zone, a breakdown) is still active? | No — add a manual breakdown-resolution action; closing needs every zone recovered and every breakdown resolved (and, once rescue exists, none active) (BR-48, BR-49) |
| Q-59 | Does closing a case need a written reason? | Yes (BR-47) |
| Q-60 | Does resolving a breakdown fault need a written reason? | Yes (BR-48) |
| Q-61 | Does each breakdown event need its own resolve action? | No, one resolve clears every open breakdown fault on the case (BR-48) |
| Q-62 | Does a delay event need the same unique-message-ID dedup as readings/breakdowns? | Yes (BR-50) |
| Q-63 | How does the close-case action know a cooling failure has recovered, when nothing today records a reading's in-range state once escalated? | [Decision 009](decisions/009-cooling-failure-recovery-tracking.md) |
| Q-64 | What state(s) on a case actually call for a rescue plan? | Only an escalated `cooling_failure` zone alert, never a plain `warning` (BR-51) |
| Q-65 | Does a `broken_down` truck with every zone still cooling fine need a rescue plan? | No — the dispatcher's resolve-breakdown action is relied on instead (BR-51) |
| Q-66 | When a `broken_down` truck has only some zones failing, is the cargo needing rescue the whole truck or only the failing zone(s)? | Only the failing zone(s) (BR-51) |
| Q-67 | How is a rescue truck's drive time to a stranded truck's mid-route estimated position computed, given only pairwise hub drive times? | Full interpolation (BR-52) |
| Q-68 | What time limit bounds BR-27's fit check when there is no active spoilage clock? | Moot — BR-51 (Q-64, Q-65) means a plan is never generated without one |
| Q-69 | When BR-30's three ranking criteria all tie, what decides the final order? | Lower truck ID (BR-54) |
| Q-70 | What re-triggers rescue-plan recomputation for a critical case? | A periodic sweep, as decision 008 used for no-signal detection (BR-55) |
| Q-71 | Which phase builds BR-32's "mark booking at risk or lost" action? | Phase 7, via a new `riskStatus` column (BR-56) |
| Q-44 | Which booking and trip statuses apply during and after a rescue? | None new — unchanged; only `booking_allocations` moves (BR-56) |
| Q-45 | How is a rescue truck's detour checked against its own deadlines, including scheduled trucks leaving early? | Early departure allowed; checked per booking (BR-53) |
| Q-72 | What is the unit that gets one AI explanation: a zone alert's current rescue plan, or the whole emergency case? | One per zone alert's current rescue plan, not per case (BR-57) |
| Q-73 | Does a critical zone's lone partial plan, or a critical zone with no plan at all, still get an AI explanation — of what? | Yes, every outcome gets one: full (ranking), partial (shortfall), or none (why no candidate qualified) (BR-58) |
| Q-74 | How often is a new explanation generated for the same zone alert: every recompute (including the critical-zone sweep), or only on a specific change? | Only when the result changes meaningfully; Ollama is not called for an unchanged sweep recompute (BR-59) |
| Q-78 | When is an approved rescue finished? BR-49 blocks closing a case while one is "active", but no status or action ends a rescue. | When the transfer is confirmed and all rescue trips are completed (BR-60) |
| Q-79 | A standby truck has no trip, and trips come only from seed data (BR-6). Approval moves cargo to a trip and zone (BR-56). What does it move to for a standby truck, and what happens to the truck afterwards? | Approval creates a dedicated trip to the cargo's destination (BR-61) |
| Q-80 | When a scheduled rescue truck leaves early (BR-53), does approval change that trip's departure or arrival time? Can customers still book its free slots? | Times are updated; capacity stays bookable until departure (BR-62) |
| Q-81 | Rescued cargo may now be on a trip that has not departed. Can its booking still be cancelled (BR-14 checks only departure)? | No (BR-63) |
| Q-82 | When several bookings share the stranded zone, which pallets go on which truck, and which are moved first by a partial plan? May one booking be divided across trucks? | Earliest deadline, then lower booking ID; splits allowed (BR-64) |
| Q-83 | After a partial plan is approved, is a new plan made for the remaining pallets, which can be decided again? | Yes, plans are recomputed for the remaining pallets (BR-65) |
| Q-84 | A partial plan is recomputed every 5 seconds (decision 010). Does a recompute with the same result make the dispatcher's view stale, or only a changed result? | Only on a meaningful change (BR-66) |
| Q-85 | Time passes between planning and approval. If a leg no longer fits the spoilage limit, or would now make the rescue truck's own bookings late, is approval refused, or allowed with a written reason? | Refused, except an explicit spoilage-limit override with a reason (BR-67) |
| Q-86 | Which time limits may an override break: the spoilage limit (BR-27), making the rescue truck's existing bookings late (BR-26 says never), or both? | The spoilage limit only (BR-68) |
| Q-87 | Which trucks can an override choose? Must they head to the cargo's destination or be standby (BR-25)? Are broken-down or cooling-failed trucks excluded? | Healthy trucks to the same destination, or eligible standby trucks (BR-69) |
| Q-88 | In an override, does the dispatcher set the pallets per truck or only pick trucks? May an override cover only part of the cargo? Can it be made when there is no plan at all? | Trucks and quantities; partial and no-plan overrides allowed (BR-70) |
| Q-89 | After a rejection, what happens next? The planner would produce the same plan again. Is it offered again unchanged, made again without the rejected trucks, or is only an override left? | Suppressed until the result changes; override stays (BR-71) |
| Q-90 | Which bookings can be marked at risk or lost: only those on a failed zone, or any? Also already rescued ones? | Only bookings with affected cargo in a failed zone (BR-72) |
| Q-91 | Can a risk status be changed or set back to normal, or is it final like a decision (BR-36)? Is a written reason required? | At risk can return to normal; lost is final; reason required (BR-73) |
| Q-92 | Does marking a booking lost or at risk change planning, for example are lost pallets left out of new plans and their slots freed? | Lost pallets leave planning, capacity is kept, tracked per allocation (BR-74) |
| Q-93 | Does approving need a written reason when no time limit is broken? | No (BR-67) |
| Q-94 | What must the conflict view show: only the message to the losing dispatcher, or also a list of losing attempts? How should a conflict be demonstrated in the console (R-8)? | Losing attempts and a two-decision simulator button (BR-75) |
| Q-95 | What must the audit history view show: every entry or per case, and which filters? Does it include full AI text and payloads? | All entries with case and category filters and details (BR-76) |
| Q-96 | Who confirms a cargo transfer (BR-60), and how? Once for the whole rescue or per rescue truck? | A dispatcher, once per rescue truck (BR-77) |
| Q-97 | What exactly does a "healthy" truck exclude (BR-69): a broken-down trip, any failed zone, a warning or no-signal? Does it apply to automatic plans too? | A broken-down trip, any failed zone, or a warning or no-signal on the receiving zone; automatic plans too (BR-78) |
| Q-98 | What departure and predicted arrival times does approval set on a rescue trip (BR-61, BR-62)? | Departure is the approval time; arrival is the plan's delivery time (BR-79) |
| Q-99 | Can customers book a standby truck's dedicated rescue trip (BR-62)? Where is that truck, and is it standby again, after the trip completes (BR-61)? | Not bookable; standby at the destination afterwards (BR-80) |
| Q-100 | Risk status is on the booking (BR-56) but losses are tracked per allocation (BR-74). Is at risk also per allocation, and what does a booking show when only some of its pallets are lost? | Per allocation; the booking shows the worst (BR-81) |
| Q-101 | BR-79 sets a rescue truck's departure to the approval time, while BR-62 keeps its spare slots bookable until actual departure. Which holds? | Bookable until the trip is marked in transit (BR-82) |
| Q-75 | Should an "unavailable" explanation be retried while the plan result is unchanged (for example, when the model was still downloading)? Today it is not. | No (BR-85) |
| Q-76 | The code asks the model for at most 300 characters per field and rejects more than 400. No requirement sets a length. Keep, change or remove the limit? | Keep: ask for 300, reject over 400 (BR-86) |
| Q-77 | A cooling-failure zone with no cargo left to rescue gets no explanation, and the console keeps showing "Generating explanation". What should it show? | "Nothing left to rescue" and no explanation (BR-84) |
| Q-102 | Lost pallets stay on the stranded truck (BR-74). If its trip is later marked completed, the booking shows delivered (with a lost mark). Is that right? | Never delivered (BR-83) |
