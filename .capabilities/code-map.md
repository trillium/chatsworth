# Watch the code run

## Purpose

See which files and functions a call uses.

## Behavior

1. Started with `pnpm start:map`, the Files tab lights up each function as it runs.
2. Without it the page runs the same.

## Example

Open Files during a call.

## Where it lives

- Backend: `backend/bun/codemap/serve.ts`, `backend/bun/codemap/start.ts`
- Frontend: `frontend/web/files.ts`
- Tests: `backend/bun/test/instrument.test.ts`, `backend/bun/test/erase.test.ts`
