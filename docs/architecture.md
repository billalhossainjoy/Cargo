# Architecture

The stack is listed in [AGENTS.md](../AGENTS.md#stack-set-by-the-owner). Reasons for choices are in [decisions/](decisions/).

## Modules

Trucks, Booking, Allocation, Emergency, Rescue Planner, Idempotency, Dispatcher, Audit, Simulator (ERP, IoT), plus the operations console. Their rules are in [requirements.md](requirements.md#business-rules). Boundaries between modules are designed in each phase's spec.

## Workspace layout

```
apps/
  api/                        Hono server, database, business rules
    src/
      modules/<feature>/      .routes .service .repository .rules .schema .types, index.ts
      lib/                    logger.ts, ...
      errors/                 app-error.ts, error-handler.ts
      config/                 env.ts
      types/                  context.ts
      app.ts
      index.ts
    drizzle/migrations/
    tests/integration/
    .env.example  drizzle.config.ts  package.json  tsconfig.json

  client/                     React console and ERP/IoT simulators
    public/
    src/
      features/<feature>/     api/ (<feature>.keys.ts, .queries.ts, .mutations.ts),
                              components/, hooks/, pages/, index.ts
      routes/                 __root.tsx, index.tsx, one folder per feature
      components/             ui/ (shadcn), layouts/, shared/
      lib/                    rpc.ts, query-client.ts, utils.ts
      hooks/  stores/  config/  assets/  styles/
      router.ts  routeTree.gen.ts  main.tsx
    .env.example  index.html  components.json  package.json  tsconfig.json  vite.config.ts

packages/
  shared/                     types and Zod schemas only
```

There is no authentication: no auth or users modules, login route, protected layout, or auth client.

## Data model

_Designed in the phase specs._

## API and live events

REST / Hono RPC. Live updates follow [decision 003](decisions/003-live-updates.md). Endpoints and events are designed in the phase specs.
