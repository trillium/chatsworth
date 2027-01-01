// The functions a level can call. A spoken command, a local model and Claude all call the same ones,
// with plain arguments. Each answers in words that can be read out: the first line, then a line for each item.
import type { Watch } from "./brain.ts";
import { dayOf, lastTurns, searchLog, written } from "./log.ts";
import { KINDS, keep, topicOf, topics, under } from "./records.ts";

type Taken = {
  type: "string" | "number";
  does: string;
  optional?: boolean;
  oneOf?: readonly string[];
};
type Args = Record<string, string | number | undefined>;
export type Fn = {
  name: string;
  does: string;
  takes: Record<string, Taken>;
  run(args: Args): string;
};

const LONGEST = 240; // letters of an answer that are read back from the log
const MOST_TURNS = 50;

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const short = (text: string) =>
  text.length > LONGEST ? `${text.slice(0, LONGEST).trimEnd()}...` : text;
const ended = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);
const listed = () =>
  topics()
    .map(({ topic, count }) => `${topic} with ${count}`)
    .join(", ");

export const FUNCTIONS: Fn[] = [
  {
    name: "record",
    does: "Files one thing the person said, so that they can find it again. Call it once for each separate thing.",
    takes: {
      text: {
        type: "string",
        does: "What they said, in their own words, without the request to save it.",
      },
      topic: {
        type: "string",
        does: "One to three plain words for where it belongs, such as garden. Use a topic that is already there when one fits.",
      },
      kind: {
        type: "string",
        does: "task for something to do, idea for something to think about, note for the rest.",
        optional: true,
        oneOf: KINDS,
      },
    },
    run({ text, topic, kind }) {
      const kept = keep({ text: String(text), topic: String(topic), kind: kind?.toString() });
      return `Filed under ${kept.topic}.`;
    },
  },
  {
    name: "topics",
    does: "Lists the topics that things are filed under, with how many each holds.",
    takes: {},
    run: () =>
      topics().length
        ? `${count(topics().length, "topic")}: ${listed()}.`
        : "Nothing is filed yet.",
  },
  {
    name: "read_topic",
    does: "Reads back what is filed under one topic, oldest first.",
    takes: { topic: { type: "string", does: "The topic to read." } },
    run({ topic }) {
      const found = under(String(topic));
      if (!found)
        return topics().length
          ? `Nothing is filed under ${topicOf(String(topic))}. The topics are ${listed()}.`
          : "Nothing is filed yet.";
      const lines = found.kept.map(({ text }, i) => `${i + 1}: ${ended(text)}`);
      return [
        `Under ${found.topic} there ${found.kept.length === 1 ? "is" : "are"} ${found.kept.length}.`,
      ]
        .concat(lines)
        .join("\n");
    },
  },
  {
    name: "search_log",
    does: "Searches the running log of every call for words, also when they were written a little differently.",
    takes: { words: { type: "string", does: "One to four words to look for, such as cow." } },
    run({ words }) {
      const hits = searchLog(String(words));
      if (!hits.length) return `Nothing in the log mentions ${words}.`;
      const lines = hits.map(({ turn: { you, answers } }, i) => {
        const answer = answers[0] ? ` The answer was: ${ended(short(answers[0].text))}` : "";
        return `${i + 1}: On ${dayOf(you)}, you said: ${ended(you.text)}${answer}`;
      });
      const mention = hits.length === 1 ? "mentions" : "mention";
      return [`${count(hits.length, "place")} in the log ${mention} ${words}.`]
        .concat(lines)
        .join("\n");
    },
  },
  {
    name: "read_log",
    does: "Reads the last turns of the running log, oldest first: what the person said and what was answered.",
    takes: { turns: { type: "number", does: "How many turns to go back, 1 to 50." } },
    run: ({ turns }) =>
      written(lastTurns(Math.min(Math.max(Math.round(Number(turns)), 1), MOST_TURNS))) ||
      "The log is empty.",
  },
];

/** What the base level may call, and what the planner may: it reads, and files nothing. */
export const BASE = ["record", "topics", "read_topic"];
export const PLANNER = ["search_log", "read_log", "topics", "read_topic"];

export const named = (names: string[]) => FUNCTIONS.filter((fn) => names.includes(fn.name));

/** A function's arguments as JSON Schema, which is how a model is told of them. */
export const schemaOf = ({ takes }: Fn) => ({
  type: "object",
  properties: Object.fromEntries(
    Object.entries(takes).map(([key, { type, does, oneOf }]) => [
      key,
      { type, description: does, ...(oneOf ? { enum: oneOf } : {}) },
    ]),
  ),
  required: Object.entries(takes)
    .filter(([, taken]) => !taken.optional)
    .map(([key]) => key),
});

/** Calls one by name. Arguments that do not fit come back as words, so that a model can try again. */
export function callFn(name: string, given: unknown, allowed?: string[]) {
  const fn = FUNCTIONS.find((one) => one.name === name && (allowed?.includes(name) ?? true));
  if (!fn) return { ok: false, text: `There is no function named ${name}.` };
  const from = (given && typeof given === "object" ? given : {}) as Record<string, unknown>;
  const args: Args = {};
  for (const [key, taken] of Object.entries(fn.takes)) {
    const value = from[key];
    const there = value !== undefined && value !== null && String(value).trim() !== "";
    if (!there && !taken.optional)
      return { ok: false, text: `${name} needs ${key}: ${taken.does}` };
    if (!there) continue;
    if (taken.type === "string") args[key] = String(value).trim();
    else if (Number.isFinite(Number(value))) args[key] = Number(value);
    else return { ok: false, text: `${name} needs ${key} as a number.` };
  }
  try {
    return { ok: true, text: fn.run(args) };
  } catch (error) {
    return { ok: false, text: `${name} failed: ${error instanceof Error ? error.message : error}` };
  }
}

/** A function call as Ollama writes it. */
export type ToolCall = { function: { name: string; arguments: unknown } };
/** The functions as a local model is offered them. */
export const toolsOf = (names: string[]) =>
  named(names).map((fn) => ({
    type: "function",
    function: { name: fn.name, description: fn.does, parameters: schemaOf(fn) },
  }));
/** A model may send arguments as text that is not JSON: then there are none, and the call says what is missing. */
export const argsOf = (given: unknown) => {
  if (typeof given !== "string") return given;
  try {
    return JSON.parse(given);
  } catch {
    return {};
  }
};
/** Makes one call for a local model, and tells `watch` what it asked and what came of it. */
export function runCall(call: ToolCall, allowed: string[], by: string, watch: Watch) {
  const { name } = call.function;
  const args = argsOf(call.function.arguments);
  const result = callFn(name, args, allowed);
  watch({
    title: `It called ${name}`,
    text: `${JSON.stringify(args)}\n\n${result.text}`,
    called: { name, args, ok: result.ok, by },
    answered: result.text,
  });
  return { name, ...result };
}
