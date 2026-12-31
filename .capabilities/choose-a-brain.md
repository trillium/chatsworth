# Choose what answers

## Purpose

Pick who thinks: Claude, the base level, a local model, a tiny model, an echo, or nothing.

## Behavior

1. Setup lists the brains and their models.
2. "Switch to Claude" and the like change brains during a call.
3. In Deterministic only the listed commands act, and no model hears anything else.

## Example

Say "commands only", and other words get a tone.

## Where it lives

- Backend: `backend/bun/brain.ts`, `backend/bun/call.ts`
- Frontend: `frontend/web/app.ts`
- Tests: `e2e/calls.ts`
