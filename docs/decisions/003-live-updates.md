# 003. Live updates

- Date: 2026-12-25
- Status: accepted
- Approved by: owner

## Context

The console needs live updates over SSE (R-13).

## Options

Events table with PostgreSQL LISTEN/NOTIFY, in-memory events, or Redis pub/sub.

## Decision

Events are saved with the change that caused them, pushed with PostgreSQL LISTEN/NOTIFY, sent over SSE, and replayed after a reconnect.

## Consequences

No message broker is needed. The events table grows and every change writes to it.
