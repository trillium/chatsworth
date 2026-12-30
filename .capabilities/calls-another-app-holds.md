# Calls that another app holds

## Purpose

Talk in an app that already has the microphone, and keep this page's rules for the call.

## Behavior

1. The app opens a call of its own at `/outside` and sends your voice; the server hears, speaks and decides the rest.
2. The app's own agent, the first mate, is one more brain you can switch to.
3. Short tones reach the app as sound.
4. Every page that is open joins the call by itself and shows it live; its buttons act on that call.

## Example

Start a voice call in the app, say "switch to Claude", and ask a question.

## Where it lives

- Contract: `contract/messages.ts`, `contract/tones.ts`
- Backend: `backend/bun/outside.ts`, `backend/bun/outside-settings.ts`, `backend/bun/parts.ts`, `backend/bun/past.ts`, `backend/bun/sound.ts`
- Frontend: `frontend/web/joined.ts`
- Tests: `backend/bun/test/outside.test.ts`, `backend/bun/test/parts.test.ts`, `backend/bun/test/sound.test.ts`
- How it works: `docs/outside-calls.md`
