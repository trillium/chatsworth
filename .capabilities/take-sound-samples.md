# Take sound samples

## Purpose

Be certain how your sounds come through, and gather enough of them to train a model on.

## Behavior

1. The voice asks for one thing at a time, such as a sound back to back, talking, or just the room. A tone starts a round
   of ten seconds, and the page shows the request with its time running.
2. Each round is kept as it reached the server, with where the sound is in it, how far it stands out from the quiet, and
   what went missing, was blank or was too loud. A round that did not come through is asked for again, and three in a row
   end it.
3. What is furthest behind is asked for next, never twice the same while something else waits.
4. Any round can be played back, on the page or in the call, and kept or dropped.
5. During a round no brain hears you and no sound moves anything. "Stop sampling" ends it at any time.

## Example

Say "sample the pop sound", pop back to back after the tone, then say "stop sampling" and "play that sample".

## Where it lives

- Backend: `backend/bun/samples/rounds.ts`, `backend/bun/samples/measure.ts`, `backend/bun/samples/plan.ts`,
  `backend/bun/samples/store.ts`, `backend/bun/samples/in-call.ts`, `backend/bun/samples/words.ts`,
  `backend/bun/samples/http.ts`
- Contract: `contract/samples.ts`
- Frontend: `frontend/web/samples.ts`
- Tests: `backend/bun/test/samples.test.ts`, `e2e/samples.ts`
