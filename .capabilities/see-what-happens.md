# See each step of a call

## Purpose

Nothing about a call is hidden.

## Behavior

1. The page shows what was heard, what was sent and what came back.
2. Each step shows how long it took and how busy the computer was.

## Example

Tap a step after a reply.

## Where it lives

- Backend: `backend/bun/call.ts`, `backend/bun/load.ts`
- Frontend: `frontend/web/flow.ts`, `frontend/web/app.ts`
- Tests: `e2e/page.ts`
