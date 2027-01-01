// The "agent" commands: fixed first words, then perhaps a number or words of your own.
// They change the level that listens and call a function straight away. A rule is matched as Talon matches one,
// so no model decides any of this.
import type { Command } from "../../contract/messages.ts";
import { plain } from "./commands.ts";
import { config } from "./config.ts";
import { digits, fits, keyOf, ways } from "./talon-rules.ts";

/** The words of your own that end a rule. */
const WORDS = "<words>";

const RULES: { id: string; rule: string; does: string }[] = [
  {
    id: "base",
    rule: "agent base",
    does: "The base level listens: a model files what you say under topics, by calling functions.",
  },
  {
    id: "strict",
    rule: "agent (deterministic | commands | command)",
    does: "Only commands do anything, and no model hears you.",
  },
  {
    id: "smart",
    rule: "agent smart [new]",
    does: "Starts the planner with an empty chat.",
  },
  {
    id: "smart context",
    rule: "agent smart context [<number_small>]",
    does: "Starts the planner with the last turns of the running log, as many as you say.",
  },
  {
    id: "smart search",
    rule: `agent smart search ${WORDS}`,
    does: "Starts the planner with the places in the running log that mention your words.",
  },
  {
    id: "search",
    rule: `agent search ${WORDS}`,
    does: "Reads out the places in the running log that mention your words. No model.",
  },
  {
    id: "note",
    rule: `agent note ${WORDS}`,
    does: "Files your words in the inbox. No model.",
  },
  // Speech to text often drops a last "s".
  {
    id: "topics",
    rule: "agent (topics | topic)",
    does: "Reads out the topics things are filed under.",
  },
  {
    id: "read",
    rule: `agent read ${WORDS}`,
    does: "Reads out what is filed under the topic you name.",
  },
];

/** One of these as it was said: with its number, or the words that ended it. */
export type AgentCommand = Command & { number?: number; words?: string };

// Your own ways of saying one come from "alsoSay", written like the rules here.
const made = RULES.flatMap(({ id, rule, does }) => {
  const all = [rule, ...(config.alsoSay[`agent ${id}`] ?? [])].flatMap((one) => {
    const open = one.endsWith(WORDS);
    return (ways(open ? one.slice(0, -WORDS.length) : one) ?? []).map((way) => ({ way, open }));
  });
  const say = all.map(
    ({ way, open }) => `${way.replace("#", "<number>")}${open ? ` ${WORDS}` : ""}`,
  );
  const keys = all.map(({ way, open }) => ({ key: keyOf(way), open }));
  return all.length
    ? [{ command: { id: `agent ${id}`, say, does, category: "Who answers" }, keys }]
    : [];
});

export const AGENT: Command[] = made.map(({ command }) => command);

/** The agent command these words are, if they are one. */
export function agentFor(text: string): AgentCommand | undefined {
  const said = digits(text);
  for (const { command, keys } of made)
    for (const { key, open } of keys) {
      if (!open) {
        const found = fits(said, key);
        if (found) return { ...command, ...found };
      } else if (said === key || said.startsWith(`${key} `)) {
        // The words as they were said: digits() would write "two cows" as "2 cows". None at all is still the command.
        const words = plain(text).split(" ").slice(key.split(" ").length).join(" ");
        return { ...command, words };
      }
    }
}
