# Cargo

A real-time B2B platform for booking temperature-controlled pallet slots on refrigerated trucks, and for rescuing the cargo when a truck breaks down or loses cooling mid-route.

Pharmaceutical distributors, seafood exporters and perishable food suppliers book individual pallet slots, not whole trucks.

## What it does

- **Booking:** places pallets in a matching temperature zone without overselling. A split booking is saved in full or not at all, and retried requests take effect once.
- **Alerts and triage:** turns temperature readings, breakdowns, delays and silent devices into warnings and one emergency case per truck, sorted by time left before spoilage.
- **Rescue planning:** proposes and ranks transfer plans. Fixed rules enforce temperature, capacity and time limits.
- **Dispatcher decisions:** approve, reject or override a plan. Of two competing decisions, only one takes effect.
- **AI explanations:** a local model summarizes a case and explains the ranking. It never makes safety decisions.
- **Audit trail:** records bookings, alerts, plans and decisions, including losing attempts.
- **Simulators:** ERP and IoT simulators in the console drive bookings, surges, retries and failures.

There is no login or roles. Seed data and spoilage limits are demo values, not product safety guidance.

## Run it

You need Docker with Docker Compose.

```sh
docker compose up
```

This starts the database, runs migrations and seed data, and starts the API, the console and a local [Ollama](https://ollama.com) model. The first start needs internet access to download the images and the model (`llama3.2:1b`, about 1.3 GB). The model runs on the CPU. If it is unavailable or slow, the console shows "explanation unavailable" and everything else keeps working.

| Service | Address |
| --- | --- |
| Console | http://localhost:5173 |
| API | http://localhost:3000 |
| PostgreSQL | localhost:5432 |
| Ollama | http://localhost:11434 |

To change a port, copy `.env.example` to `.env` and edit it (`OLLAMA_PORT` can be set there too).

After changing dependencies or root configuration, run `docker compose up --build`.

### Console pages

| Page | Use it to |
| --- | --- |
| Trucks, Trips | See the fleet and change statuses |
| Bookings | Book, cancel, and simulate surges and retries |
| Cases | Simulate device messages, handle emergencies and decide on rescue plans |
| History | Read the audit trail |

## Development

Working on the host needs Node.js 24 or later and pnpm 11.

```sh
pnpm install
pnpm test        # needs the Compose database running
pnpm typecheck
pnpm lint        # pnpm format to fix
pnpm --filter @cargo/api db:generate   # new migration from the Drizzle schema
```

## Stack

TypeScript in a pnpm workspace: React, Vite, shadcn/ui and TanStack Router and Query on the front end; Hono, Zod, Drizzle and PostgreSQL on the back end; server-sent events for live updates; Vitest and Biome.

```
apps/api         Hono server, database and business rules
apps/client      React console and simulators
packages/shared  Types and Zod schemas
docs             Requirements, specs, decisions and tasks
```

## Documentation

- [Requirements and business rules](docs/requirements.md)
- [Architecture](docs/architecture.md)
- [Decisions](docs/decisions/)
- [Feature specs](docs/specs/)
- [Tasks and status](docs/tasks.md)
- [Rules for contributors and AI agents](AGENTS.md)
