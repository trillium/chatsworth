# One screen at a time, on a canvas

## Purpose

Use the page on a phone without scrolling: large slides that each fill the screen, with the controls under your thumbs.

## Behavior

1. Each slide is as large as the screen, and a headline leads it. A long list goes on over more pages of its slide.
2. Every slide has a fixed place. A swipe goes to the one beside, above or below it, and the arrows go through them all.
3. Zoom out, with a pinch or the magnifier, to see all of them. Tap one to land on it, or a part of it to come closer.
4. The call, the sections and who answers are at the bottom. Who answers opens a tray with the model and how you are heard.
5. The part of the reply being read is the headline, and "go next" changes both.
6. The steps of the reply fill a slide as a graph. They show under each reply only if you switch that on in Setup.
7. In a call, "next slide", "previous slide", "zoom out", "zoom in", "show steps", "show map" and "show" with a section move you. On the page with tabs, those words
   open the next tab, the one before, or the one you name.

## Example

Ask something, hear the first part, say "go next", then "show steps", then "zoom out".

## Where it lives

- Contract: `contract/messages.ts`
- Backend: `backend/bun/commands.ts`, `backend/bun/call.ts`, `backend/bun/served.ts`
- Frontend: `frontend/canvas/canvas.ts`, `frontend/canvas/deck.ts`, `frontend/canvas/touch.ts`, `frontend/canvas/steps.ts`
- Tests: `e2e/canvas.ts`, `e2e/page.ts`, `test/frontends.test.ts`
