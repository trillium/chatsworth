# Hosted models on a switch

## Purpose

Rely on local models by default, and let a hosted model such as Claude answer only when you choose.

## Behavior

1. One switch, off by default, is kept with the other picks, so every page and a call that another app holds read the
   same.
2. Off: no level, fallback or planner starts a hosted model. A local model answers, the base level's stand-in is a
   local model, and the planner is the strongest local model (the largest one, until they are compared).
3. Off: "switch to Claude" and the page's Claude button answer "Hosted models are off. Say hosted on." and changes nothing.
4. On: everything may be sent to a hosted model, the log and other people's words included. Both pages show that it
   is on, and a tone says so.
5. "Hosted on", "hosted off" and the control on the page change it, also in a call. It stays on until you say
   "hosted off".
6. Switching off in a call ends the hosted chat at once, and a local model answers from then on. Commands-only mode
   stays as it was. Switching on again starts a new hosted chat, never a dead one.
7. One gate refuses every hosted start while the switch is off, and one place in a call decides which brain it gets.
8. A call that Infinitary holds keeps its first mate either way.

## Example

Say "hosted on", then "switch to Claude". Later say "hosted off": the chat with Claude ends and a local model listens.

## Where it lives

- Backend: `backend/bun/hosted.ts`, `backend/bun/picks.ts`, `backend/bun/brain.ts`, `backend/bun/base.ts`,
  `backend/bun/planner.ts`, `backend/bun/config.ts`, `backend/bun/commands.ts`, `backend/bun/call.ts`
- Contract: `contract/messages.ts`
- Frontend: `frontend/web/app.ts`, `frontend/canvas/dock.ts`
- Tests: `e2e/calls.ts`, `e2e/canvas.ts`, `backend/bun/test/hosted.test.ts`, `backend/bun/test/picks.test.ts`, `backend/bun/test/commands.test.ts`
