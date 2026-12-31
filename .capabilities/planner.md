# A planner that starts fresh

## Purpose

Think something through with a stronger model, which knows as much of what was said before as you hand it.

## Behavior

1. "Agent smart" or "agent smart new" starts the planner with an empty chat.
2. "Agent smart context" hands it the last turns of the running log, and a number says how many.
3. "Agent smart search" and your words hand it the places in the log that mention them.
4. Once it listens, it can search the log and read what was filed by itself, when you ask it to go back. It files
   nothing.
5. The settings name its model under `smart`.

## Example

"Agent smart search cow", then "what did we decide about her?"

## Where it lives

- Backend: `backend/bun/planner.ts`, `backend/bun/functions.ts`, `backend/bun/door.ts`, `backend/bun/brain.ts`,
  `backend/bun/call.ts`
- Tests: `backend/bun/test/planner.test.ts`, `backend/bun/test/base.test.ts`, `e2e/calls.ts`
