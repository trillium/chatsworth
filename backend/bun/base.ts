// The base level's brain: it files what you say by calling functions. A local model is asked first, and a model
// stands by: Claude while hosted models are on, a local model while they are off. What you hear is what the functions answered, never a model's own claim that something was saved.
import type { ChatMessage } from "../../contract/messages.ts";
import type { Brain, State, Watch } from "./brain.ts";
import { config } from "./config.ts";
import { BASE, callFn, named, schemaOf } from "./functions.ts";

export const BASE_INSTRUCTIONS = `You keep a person's spoken notes. Each message is something they said out loud, as speech to text wrote it down.
Everything they say is either something to keep, or a question about what they have kept.
For something to keep, call record with their own words as the text. When they say several things at once, make a call for each, all together.
Give each thing a topic of one to three plain words that names what it is about, such as travel, recipes or work. Things about the same subject go under the same topic, and a new subject gets a new one.
For a question about what they have kept, call topics to list all of it, or read_topic for the one topic they name.
The person hears what the functions answer, not your words. So always make the call, and never say that something was saved, or what a topic holds, without it.`;
const NUDGE =
  "You called no function. What they said is either something to keep, which needs record, or a question about what they have, which needs topics or read_topic. Make the call now.";

const NOTHING = "Nothing was filed for that.";

const ROUNDS = 3; // times a model may try again when its calls did not work
const WAIT_MS = 60000; // for one answer, which the first time includes loading the model
const TURNS = 4; // earlier things said that go along each time, with the calls they led to

type ToolCall = { function: { name: string; arguments: unknown } };
type Message =
  | ChatMessage
  | { role: "assistant"; content: string; tool_calls: ToolCall[] }
  | { role: "tool"; tool_name: string; content: string };
/** The parts read here of what Ollama answers. */
type Answer = {
  error?: string;
  message?: { content?: string; tool_calls?: ToolCall[] };
  prompt_eval_count?: number;
  eval_count?: number;
};
/** A call that was made for what you just said, what the function answered, and in which round of asking. */
type Made = { name: string; ok: boolean; said: string; round: number };

const tools = named(BASE).map((fn) => ({
  type: "function",
  function: { name: fn.name, description: fn.does, parameters: schemaOf(fn) },
}));
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
// A model that can't make a call often writes it out as its answer instead.
const writtenOut = (content: string) =>
  /<tool_call>|<invoke\b|<parameter\b|^\s*(```(json)?\s*)?\{\s*"(name|function|tool)"\s*:/.test(
    content,
  );
const argsOf = (given: unknown) => {
  if (typeof given !== "string") return given;
  try {
    return JSON.parse(given);
  } catch {
    return {};
  }
};

const filed = (made: Made[]) => made.filter((one) => one.ok && one.name === "record");

/** What is read out: where things were filed, or else what it first looked up. */
function spoken(made: Made[]) {
  if (filed(made).length) return [...new Set(filed(made).map((one) => one.said))].join(" ");
  const looks = made.filter((one) => one.ok);
  return looks.findLast((one) => one.round === looks[0]?.round)?.said ?? "";
}

export function makeBase(wanted: {
  watch: Watch;
  state: State;
  /** The model that stands by, with the same instructions and functions. It reports its calls to `watch`. With none,
   * a failure is reported and the next words try the local model again. */
  fallback?: (watch: Watch) => Brain;
  /** What the person hears the stand-in called. */
  standsIn?: () => string;
  url?: string;
  model?: string;
  waitMs?: number;
}): Brain {
  const { watch, state, url = config.base.url, model = config.base.model } = wanted;
  const history: ChatMessage[] = [];
  const earlier: Message[][] = []; // each thing said to the local model, with the calls it led to
  const stop = new AbortController();
  let other: Brain | undefined;
  /** The local model failed outright, so the other one answers from now on. */
  let handedOver = false;
  let made: Made[] = [];

  async function loaded(signal: AbortSignal) {
    const all = (await (await fetch(`${url}/api/ps`, { signal })).json()) as {
      models?: { name: string; context_length?: number }[];
    };
    return all.models ?? [];
  }

  async function ask(messages: Message[]) {
    const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(wanted.waitMs ?? WAIT_MS)]);
    // Asking a loaded model for another context size makes Ollama reload it, so it is asked for the size it has.
    const size = (await loaded(signal)).find((one) => one.name === model)?.context_length ?? 8192;
    const body = {
      model,
      stream: false,
      think: false,
      keep_alive: "5m",
      options: { num_ctx: size },
      messages,
      ...(messages.length ? { tools } : {}),
    };
    const response = await fetch(`${url}/api/chat`, {
      method: "POST",
      signal,
      body: JSON.stringify(body),
    });
    const answer = (await response.json().catch(() => ({}))) as Answer;
    if (!response.ok || answer.error)
      throw new Error(answer.error ?? `Ollama answered HTTP ${response.status}`);
    return answer;
  }

  // Load it early, but only into an empty seat: a request that waits holds up everyone else's.
  loaded(stop.signal)
    .then((all) => (all.length ? undefined : ask([])))
    .catch(() => {});

  /** Lets the local model make its calls for these words. They are in `made` as they happen. */
  async function local(text: string) {
    const turn: Message[] = [{ role: "user", content: text }];
    const messages = () => [
      { role: "system" as const, content: BASE_INSTRUCTIONS },
      ...earlier.slice(-TURNS).flat(),
      ...turn,
    ];
    watch({
      title: `Sent to ${model}`,
      text: `${messages().length} messages, and ${tools.length} functions it can call.`,
      raw: JSON.stringify({ messages: messages(), tools }, null, 2).slice(0, 8000),
    });
    state({ phase: "asked", detail: `Sent to ${model}. Nothing back yet.` });
    let nudged = false;
    for (let round = 0; round <= ROUNDS; round++) {
      const answer = await ask(nudged && !made.length ? [...messages(), nudge()] : messages());
      const calls = answer.message?.tool_calls ?? [];
      const content = (answer.message?.content ?? "").trim();
      watch({
        title: calls.length ? `It asks for ${calls.length} function calls` : "It asks for none",
        text: `${content}\n\nRead ${answer.prompt_eval_count ?? 0} tokens, wrote ${answer.eval_count ?? 0}.`,
        raw: JSON.stringify(answer, null, 2).slice(0, 8000),
        tokens: { read: answer.prompt_eval_count ?? 0, wrote: answer.eval_count ?? 0 },
      });
      if (!calls.length) {
        if (writtenOut(content))
          throw new Error(`${model} wrote a function call out as words, in place of making it.`);
        if (made.length || nudged) break;
        nudged = true; // once more, and told what is missing
        continue;
      }
      state({ phase: "writing", detail: "It is calling functions." });
      turn.push({ role: "assistant", content: "", tool_calls: calls });
      for (const call of calls) {
        const { name } = call.function;
        const args = argsOf(call.function.arguments);
        const result = callFn(name, args, BASE);
        watch({
          title: `It called ${name}`,
          text: `${JSON.stringify(args)}\n\n${result.text}`,
          called: { name, args, ok: result.ok, by: model },
          answered: result.text,
        });
        made.push({ name, ok: result.ok, said: result.text, round });
        turn.push({ role: "tool", tool_name: name, content: result.text });
      }
      // Filing is the whole job. After a look it may still file, once: a model left to go on looks up what
      // nobody asked for.
      const looks = new Set(made.filter((one) => one.ok).map((one) => one.round));
      if (filed(made).length || looks.size > 1) break;
    }
    // The next thing said goes with how this one was done: its calls, and no claim in words.
    if (made.some((one) => one.ok)) earlier.push(turn);
  }
  const nudge = (): Message => ({ role: "user", content: NUDGE });

  /** The stand-in takes these words. Its own words are read out only when it called nothing. */
  async function standIn(text: string) {
    if (!wanted.fallback) throw new Error("Nothing stands in.");
    other ??= wanted.fallback((seen) => {
      const called = seen.called && { ...seen.called, by: other?.label };
      if (called)
        made.push({ name: called.name, ok: called.ok, said: seen.answered ?? "", round: 0 });
      watch({ ...seen, called });
    });
    made = [];
    const words = await other.reply(text);
    return spoken(made) || (writtenOut(words) ? NOTHING : words);
  }

  async function answer(text: string) {
    if (handedOver) return standIn(text);
    made = [];
    try {
      await local(text);
    } catch (error) {
      if (stop.signal.aborted) throw error;
      watch({ title: "The local model did not manage", text: messageOf(error) });
      if (!wanted.fallback) throw error;
      handedOver = true;
      const by = wanted.standsIn?.() ?? "Claude";
      state({ phase: "asked", detail: `The local model did not manage. ${by} has it now.` });
      return `The local model did not manage, so ${by} is filing from now on. ${await standIn(text)}`;
    }
    if (made.some((one) => one.ok)) return spoken(made);
    if (!wanted.fallback) return NOTHING;
    const by = wanted.standsIn?.() ?? "Claude";
    watch({ title: "The local model called nothing that worked", text: `${by} takes this one.` });
    state({ phase: "asked", detail: `The local model called nothing. ${by} takes this one.` });
    return standIn(text).catch(() => NOTHING);
  }

  return {
    get label() {
      return handedOver && other
        ? `Base: ${other.label}`
        : `Base: ${model} in Ollama, calling functions`;
    },
    context: history,
    async reply(text) {
      const reply = await answer(text);
      history.push({ role: "user", content: text }, { role: "assistant", content: reply });
      return reply;
    },
    close() {
      stop.abort();
      other?.close();
    },
  };
}
