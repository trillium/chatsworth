# Spoken commands

## Purpose

Do a fixed thing with fixed words, without a model.

## Behavior

1. A command matches word for word, before any model.
2. The same words always do the same thing.
3. Setup lists every command.

## Example

Say "how fast was that".

## Where it lives

- Backend: `backend/bun/commands.ts`, `backend/bun/call.ts`
- Frontend: `frontend/web/app.ts`
- Tests: `backend/bun/test/commands.test.ts`
