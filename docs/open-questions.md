# Open questions

Nothing here may be assumed. Answer by ID. Answers go into [requirements.md](requirements.md) or a [decision record](decisions/), and the question moves to "Answered".

"Phase" is the first phase of the [implementation plan](implementation-plan.md) that cannot be finished without the answer.

## Open

| ID | Question | Phase |
| --- | --- | --- |
| Q-42 | A truck breaks down but its cooling still works: what time limit applies to its cargo? | 4 |
| Q-43 | Cooling recovers after a warning or a declared failure: what happens to the case? | 4 |
| Q-46 | Does a breakdown affect the spoilage clock of every zone? Do zone failures on one truck keep separate clocks? | 4 |
| Q-44 | Which booking and trip statuses apply during and after a rescue? | 5 |
| Q-45 | How is a rescue truck's detour checked against its own deadlines, including scheduled trucks leaving early? | 5 |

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
