# Thinking levels, changed by voice

## Purpose

Go between three ways of listening without looking at the page: one that files, one that only obeys, and one that plans.

## Behavior

1. "Agent base" lets the base level listen, "agent commands" only the commands, and "agent smart" the planner.
2. The words are matched against rules, as Talon matches a command. No model decides which level listens.
3. A rule can end in a number or in words of your own: "agent smart context five", "agent smart search cow".
4. `alsoSay` in the settings takes other ways of saying one, written like the rules.
5. Setup lists them with the other commands.

## Example

Say "agent commands", and from then on other words get a tone.

## Where it lives

- Backend: `backend/bun/agent.ts`, `backend/bun/call.ts`
- Tests: `backend/bun/test/agent.test.ts`, `e2e/calls.ts`
