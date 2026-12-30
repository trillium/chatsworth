# Keep what it did not understand

## Purpose

Learn which words and sounds to accept next.

## Behavior

1. Off until the settings turn it on.
2. Each miss is saved with its clip, the closest command and what you did next.
3. The Sounds tab lists them.

## Example

Say something close to a command.

## Where it lives

- Backend: `backend/bun/misses.ts`, `backend/bun/closest.ts`, `backend/bun/wav.ts`
- Frontend: `frontend/web/misses.ts`
- Tests: `backend/bun/test/closest.test.ts`
