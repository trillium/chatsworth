# Programs of your own

## Purpose

Let a spoken command run a program on your computer.

## Behavior

1. `tools` in the settings lists the words and the command to run.
2. Nothing goes to a model.
3. A program can give a list, which is read an item at a time.

## Example

"Read my tasks", then "tell me more".

## Where it lives

- Backend: `backend/bun/tools.ts`, `backend/bun/call.ts`
- Tests: `backend/bun/test/tools.test.ts`
