# Replies in parts

## Purpose

Go through a long reply a part at a time.

## Behavior

1. "Go next", "go previous" and "repeat that" move between parts.
2. "Play all" plays what is left.
3. A part that was heard plays again from memory.

## Example

Ask for three facts, then say "go next".

## Where it lives

- Backend: `backend/bun/call.ts`, `backend/bun/speech/words.ts`
- Frontend: `frontend/web/app.ts`, `frontend/web/flow.ts`
- Tests: `e2e/calls.ts`
