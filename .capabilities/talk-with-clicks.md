# Talk with clicks and mouth sounds

## Purpose

Choose when your words count, with buttons or with sounds you make.

## Behavior

1. Words count only between Start and Stop, and wait as a draft.
2. The draft can be edited, added to and submitted.
3. A detector of your own can press the same buttons by sound.
4. In a reply, one sound plays the next part, one the part before and one the same part again, hands-free too.
5. While sounds are listened for, the microphone has no echo, noise or loudness filter.

## Example

Cluck twice, talk, click your tongue, then click it again to submit.

## Where it lives

- Backend: `backend/bun/clicks.ts`, `backend/bun/click-rules.ts`, `backend/bun/detector.ts`
- Frontend: `frontend/web/clicks.ts`, `frontend/web/sounds.ts`
- Tests: `backend/bun/test/click-rules.test.ts`
