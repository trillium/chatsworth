// What the planner starts with. Its chat is always a new one: it knows nothing of the call so far unless you hand it
// the last turns of the running log, or the places in the log that mention some words.
import { config } from "./config.ts";
import { lastTurns, searchLog, type Turn, written } from "./log.ts";

// The instructions a page sends may say that there are no tools at all, so this says what there is.
export const CAN_LOOK =
  "In this chat you do have functions, and they are your only tools: they look into the running log of this person's calls, and into what they have filed. Use them when they ask what was said or kept before.";
const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** `context` goes into the planner's instructions, and `say` is read out. */
export type PlannerStart = { context: string; say: string };

const withTurns = (lead: string, turns: Turn[]) => `${CAN_LOOK}\n\n${lead}\n\n${written(turns)}`;

export function plannerStart(
  how: "new" | "context" | "search",
  { number = config.smart.turns, words = "" } = {},
): PlannerStart {
  if (how === "context") {
    const turns = lastTurns(number);
    if (!turns.length)
      return {
        context: CAN_LOOK,
        say: "The log is empty, so the planner starts with an empty chat.",
      };
    return {
      context: withTurns("This was said before, oldest first:", turns),
      say: `The planner is listening, and has the last ${count(turns.length, "turn")}.`,
    };
  }
  if (how === "search") {
    const turns = searchLog(words).map((hit) => hit.turn);
    if (!turns.length)
      return {
        context: CAN_LOOK,
        say: `Nothing in the log mentions ${words}. The planner starts with an empty chat.`,
      };
    return {
      context: withTurns(`These places in the log mention ${words}, the best match first:`, turns),
      say: `The planner is listening, and has ${count(turns.length, "place")} in the log that ${turns.length === 1 ? "mentions" : "mention"} ${words}.`,
    };
  }
  return { context: CAN_LOOK, say: "The planner is listening, with an empty chat." };
}
