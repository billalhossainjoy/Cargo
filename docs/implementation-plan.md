# Implementation plan

Status: **approved by the owner on 2026-12-25.** Each phase still needs an approved spec before code.

## Approach

- Each phase ends with something you can run and see: API, live console view, and tests together.
- Safety rules are enforced in deterministic code and the database. The AI never decides them.
- Each phase starts with its spec. The spec needs the phase's [open questions](open-questions.md) answered and the owner's approval.
- Concurrency, idempotency, and atomicity are tested against a real PostgreSQL, not mocks.
- Layout: `apps/api`, `apps/client`, `packages/shared`. See [architecture.md](architecture.md).

## Phases

```
1 Foundation → 2 Trucks + Audit → 3 Booking → 4 Alerts → 5 Rescue (rules) → 6 AI explanations
                                                                  └→ 7 Dispatcher → 8 Hardening
```

Phases 6 and 7 both follow phase 5 and do not depend on each other.

### Phase 1: Foundation
- pnpm workspace with `apps/api`, `apps/client`, `packages/shared`; TypeScript, Biome, Vitest.
- Hono API with a health check; React + Vite shell with shadcn/ui, TanStack Router and Query, Hono RPC client.
- PostgreSQL, Drizzle, migrations, seed step, separate test database.
- Docker Compose: one command starts database, migrations, seed, API, and client.
- **Done when:** a fresh clone starts with one command and the console shows the API as healthy.
- **Spec:** [001-foundation](specs/001-foundation.md).

### Phase 2: Trucks, hubs, and audit (BR-1 to BR-7, BR-38)
- Hubs, drive times, trucks, zones, trips, dispatcher names; seed data.
- Append-only audit log that later phases write to in the same transaction as their change.
- Events table, LISTEN/NOTIFY, SSE with replay; console view of trucks and free slots.
- **Done when:** the console shows seeded trucks and capacity, and a change appears live.

### Phase 3: Booking, allocation, idempotency (R-1 to R-3, BR-8 to BR-16)
- Booking and cancel API, truck choice and splitting.
- All-or-nothing transaction with row locks and a capacity check constraint.
- Idempotency keys, built in from the start.
- ERP simulator in the client: single bookings, surges, retries.
- **Done when:** 500 concurrent requests for 50 slots oversell nothing, save nothing partly, all get an answer, and a retried request books once.

### Phase 4: Alerts and triage (R-3, R-4, BR-17 to BR-22)
- Reading and event intake with duplicate handling.
- Warning, cooling failure, no-signal, and delay detection; one case per truck.
- IoT simulator in the client: readings, breakdowns, cooling failures, retries.
- **Done when:** a simulated failure shows the affected cargo live, and a repeated message has no second effect.
- **Open:** Q-42, Q-43, Q-46.

### Phase 5: Rescue planner, fixed rules only (R-4, BR-23 to BR-32)
- Position estimate, candidate filtering, splitting, ranking, critical and partial cases.
- **Done when:** every proposed option passes all safety rules, and plans appear within a minute of the failure being declared.
- **Open:** Q-42, Q-44, Q-45, Q-46.

### Phase 6: AI explanations (R-5, R-12, BR-39, BR-40)
- Ollama in Docker Compose; model chosen by a short speed test on this machine.
- Short summary of the case and the top plan, added after plans are shown; output validated with Zod; 30-second timeout.
- **Done when:** slow, missing, or invalid AI output never delays or blocks a plan or approval.

### Phase 7: Dispatcher decisions (R-6, R-7, BR-33 to BR-37)
- Approve, reject, override; version check; capacity and temperature re-checked at approval.
- Conflict view and audit history view in the console.
- **Done when:** simultaneous decisions yield one winner, one rescue, and a correct history.
- **Open:** Q-43, Q-44.

### Phase 8: Hardening
- End-to-end scenarios for all four business problems.
- Surge, retry-storm, and recovery-time tests; restart behaviour; README.
- **Done when:** every requirement and business rule has a passing test or a demonstrated check.

## Risks

- **Local AI speed.** This machine has a GeForce GT 1030 (4 GB) and 15 GB RAM. Only small models are realistic, and explanations may often be slow.
- **First start.** The model must be downloaded once, which needs internet and takes a while. GPU access from Docker needs extra host setup; CPU-only is slower.
- **Browser simulators.** Surges from the console are not fully concurrent, so server tests prove the no-oversell rule. Simulators stop when the console is closed.
- **Zero spoilage.** Software cannot guarantee it when no safe truck exists (BR-32).
- **No login.** The audit trail cannot prove who decided (BR-37).
