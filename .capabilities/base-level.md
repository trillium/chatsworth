# A base level that files what you say

## Purpose

Say things as they come, and find them again under a topic.

## Behavior

1. A local model hears each thing you say and files it by calling a function, under a topic it picks.
2. It can also list the topics and read one back.
3. What you hear is what the functions answered, never a model's own word that something was saved.
4. A local model that calls nothing is asked once more. If it still calls nothing, a Claude model takes that one thing.
5. When the local model fails outright, the Claude model takes over for the rest of the chat, and says so once.
6. What is filed is one JSON line each in `data/records.jsonl`.
7. The page shows each function that was called, and the running log keeps them with the model that called.

## Example

"The tomatoes need water on Friday." It answers "Filed under garden."

## Where it lives

- Backend: `backend/bun/base.ts`, `backend/bun/records.ts`, `backend/bun/functions.ts`, `backend/bun/door.ts`,
  `backend/bun/brain.ts`
- Frontend: `frontend/web/index.html`, `frontend/web/app.ts`
- Tests: `backend/bun/test/base.test.ts`, `backend/bun/test/functions.test.ts`, `backend/bun/test/door.test.ts`,
  `e2e/calls.ts`
