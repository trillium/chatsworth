# Talk out loud with a model

## Purpose

Hold a spoken conversation, with the hearing and the speaking on your own computer.

## Behavior

1. The page sends the microphone to the server, which turns it into words.
2. The words go to the brain, and its reply is read aloud.
3. Speaking over the reply stops it.

## Example

Press Start call, ask a question, and hear the answer.

## Where it lives

- Backend: `backend/bun/call.ts`, `backend/bun/speech/voice.ts`, `backend/bun/speech/server.ts`
- Frontend: `frontend/web/app.ts`, `frontend/web/mic.ts`
- Tests: `e2e/calls.ts`, `e2e/page.ts`
