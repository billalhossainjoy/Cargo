# 013. How long a request waits for a database connection

- Date: 2026-12-26
- Status: accepted
- Approved by: owner

## Context

The pool gave up after 2 seconds. Under a booking surge (BR-16: 500 concurrent requests, an answer to every one) later requests waited longer than that and got a server error, so `booking-surge` failed intermittently.

## Options

- 30 seconds.
- No limit.
- 10 seconds.

## Decision

30 seconds.

## Consequences

- A database that refuses connections still fails at once; one that hangs can hold a request, including the health check, for up to 30 seconds.
