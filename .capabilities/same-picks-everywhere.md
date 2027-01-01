# The same picks everywhere

## Purpose

Pick once, on any device, and have it hold on all of them.

## Behavior

1. The server keeps who answers, the model of each brain, whether hosted models may be used, how you are heard, the
   voices and the instructions.
2. A pick on one page reaches every open page at once.
3. A call that another app holds begins with the same picks.

## Example

Pick Claude and haiku on the laptop, then start a call in the app on the phone.

## Where it lives

- Contract: `contract/messages.ts`
- Backend: `backend/bun/picks.ts`
- Frontend: `frontend/web/picks.ts`
- Tests: `backend/bun/test/picks.test.ts`, `e2e/page.ts`, `e2e/calls.ts`
