# Spoken notes

## Purpose

Leave a suggestion, an expectation or a complaint by voice.

## Behavior

1. In Deterministic, the first word decides the kind, and the rest is kept as heard.
2. Each note is one JSON line.
3. "Scratch that" takes the last one back.

## Example

"I suggest larger buttons on the page."

## Where it lives

- Backend: `backend/bun/notes.ts`
- Frontend: `frontend/web/app.ts`
- Tests: `backend/bun/test/notes.test.ts`, `e2e/calls.ts`
