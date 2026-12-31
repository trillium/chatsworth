# Come back where you left off

## Purpose

A locked phone or a reload does not lose your place.

## Behavior

1. The browser keeps the open tab, a draft and what was said; your picks come from the server.
2. A call that was cut off goes on within the hour.
3. The same chat is kept for a quarter of an hour.

## Example

Reload during a call.

## Where it lives

- Backend: `backend/bun/parking.ts`, `backend/bun/call.ts`
- Frontend: `frontend/web/keep.ts`, `frontend/web/app.ts`
- Tests: `backend/bun/test/parking.test.ts`, `e2e/page.ts`
