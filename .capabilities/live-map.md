# A live map of the voice system

## Purpose

See how the voice system works while you use it: which piece has your words now, which brain is connected, and how full
its context is.

## Behavior

1. A Mermaid graph, taller than wide, shows the pieces. The mic feeds the sound model (language) and the noise model
   (actions).
2. Words go from the sound model through the deterministic matcher to the agent. A match leaves for the deterministic
   actions, which have their own line to audio out.
3. The noise model has no line to the agent. Its sound notices go to audio out.
4. The agent is at the center left. Beside it are the brains as a ladder of equal boxes: Opus or Fable, Sonnet, Haiku and
   the local model. A line goes from the agent to each brain that is connected, and the one that is asked now has the
   stronger line.
5. What the agent says goes through text to speech into audio out.
6. Each connected brain shows how full its context was after its last answer, as a bar and a share of its room. From 80%
   the bar turns orange. A model that does not say how much room it has shows its tokens.
7. During a call, a box lights up while it works, and a dot goes along a line each time something is handed over.
8. Tap a box to go inside it: what it does in full, and the last things it did with their times. A pinch zooms too.
9. "Show map" opens it. In a call that another app holds, it shows that call.
10. With reduced motion, the lines light up and no dots move.

## Example

Start a call, say "show map", and ask something. Then say "go next", and see it leave at the matcher.

## Where it lives

- Contract: `contract/messages.ts`
- Backend: `backend/bun/brain.ts`, `backend/bun/base.ts`, `backend/bun/call.ts`
- Frontend: `frontend/web/map-graph.ts`, `frontend/web/map-state.ts`, `frontend/web/map.ts`, `frontend/web/map-zoom.ts`
- Tests: `test/map.test.ts`, `backend/bun/test/connected.test.ts`, `e2e/page.ts`, `e2e/canvas.ts`
