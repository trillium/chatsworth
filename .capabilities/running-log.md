# A running log of every call

## Purpose

Keep what was said from one call to the next, so that it can be found again.

## Behavior

1. Everything you say that counts is one JSON line in `data/log.jsonl`, with what came of it.
2. Each answer goes in beside the words it answers, with who gave it and the functions it called.
3. A search also finds words that were written a little differently: "cow" finds "cows", and "high school" finds
   "highschool".
4. Commands and words that matched nothing are kept too, but are no part of the conversation. A search and the planner
   pass them over.
5. The log stays on your computer. A model sees a piece of it only when you ask for that.

## Example

"Agent search cow" reads out each place where a cow came up.

## Where it lives

- Backend: `backend/bun/log.ts`, `backend/bun/letters.ts`, `backend/bun/call.ts`
- Tests: `backend/bun/test/log.test.ts`, `e2e/calls.ts`
