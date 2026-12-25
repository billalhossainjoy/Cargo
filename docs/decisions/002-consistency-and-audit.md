# 002. Concurrency, idempotency, and audit

- Date: 2026-12-25
- Status: accepted
- Approved by: owner

## Context

R-1, R-2, R-3, R-6, and R-7 must hold under concurrent requests and retries.

## Options

- Overselling: row locks, optimistic retry, or serializable transactions.
- Idempotency store: PostgreSQL, Redis, or server memory.
- Dispatcher conflicts: version number, claiming a case, or last write wins.
- Audit: append-only, append-only with hash chain, or a normal table.

## Decision

- One transaction with row locks taken in a fixed order, plus a database check constraint on capacity.
- Idempotency keys in PostgreSQL with a unique constraint, written in the same transaction as the effect.
- A version number on each rescue case. The first decision wins and later ones are rejected.
- An append-only audit table, with updates and deletes blocked by the database, written in the same transaction as the change.

## Consequences

- Competing bookings for the same trucks wait for each other.
- A database administrator could still remove the audit protection. There is no tamper detection.
