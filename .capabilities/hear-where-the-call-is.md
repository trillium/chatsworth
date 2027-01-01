# Hear where the call is

## Purpose

Know without looking that the call is on, that your words were taken, that there is more to hear, and that it ended.

## Behavior

1. Three rising notes: the call is on. Three falling notes: it has ended.
2. One high note: your words were taken, and passed on.
3. Two of the same note: there is more of the reply. Say "go next", or make your stop sound.
4. No tone is taken by the click detector for a sound of yours.
5. Four notes say that hosted models are on: when they are switched on, and when a call on Claude or
   the base level begins.
6. A reply ends in a moment of quiet, so that a player that drops its last moment drops no word.

## Example

Ask a question, hear the high note, then the first part, then two notes.

## Where it lives

- Contract: `contract/tones.ts`
- Backend: `backend/bun/call.ts`, `backend/bun/outside.ts`, `backend/bun/sound.ts`, `backend/bun/speech/voice.ts`
- Frontend: `frontend/web/app.ts`
- Tests: `backend/bun/test/sound.test.ts`, `e2e/calls.ts`
