# Functions called by voice

## Purpose

Reach what was filed and what was said with no model at all.

## Behavior

1. "Agent note" and your words files them in the inbox.
2. "Agent topics" reads out the topics, and "agent read" with a topic's name reads what is under it.
3. "Agent search" and your words reads out the places in the running log that mention them.
4. A list is read an item at a time, and "go next" goes on.
5. These are the same functions that the base level and the planner call.

## Example

"Agent read garden."

## Where it lives

- Backend: `backend/bun/functions.ts`, `backend/bun/agent.ts`, `backend/bun/call.ts`
- Tests: `backend/bun/test/functions.test.ts`, `backend/bun/test/agent.test.ts`, `e2e/calls.ts`
