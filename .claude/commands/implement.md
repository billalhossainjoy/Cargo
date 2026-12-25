---
description: Build the next task of an approved spec
argument-hint: <spec file>
---

Implement: $ARGUMENTS

1. Read the spec. If its status is not `approved` or it has open questions, stop and say so.
2. Take the next unchecked task for this spec in `docs/tasks.md`. If there is none, propose a task breakdown first.
3. Build only that task, with tests for its acceptance criteria.
4. Run tests, type check and lint, and report the real results.
5. Update `docs/tasks.md` and any affected docs. Do not commit unless asked.
