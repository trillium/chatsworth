// The base level's brain: it files what you say by calling functions. A local model is asked first. When it can't
// make the calls, a Claude model takes over for the rest of the chat, and says so once.
import type { ChatMessage } from "../../contract/messages.ts";
import type { Brain, State, Watch } from "./brain.ts";
import { config } from "./config.ts";
import { BASE, callFn, named, schemaOf } from "./functions.ts";

export const BASE_INSTRUCTIONS = `You keep a person's spoken notes. Each message is something they said out loud, as speech to text wrote it down.
Call record for every thing worth keeping, once for each separate thing. Keep their own words in the text. Give each a topic of one to three plain words, and use a topic that is already there when one fits: call topics first when you are not sure which exist.
When they ask what they have, call topics or read_topic and answer from what comes back.
After the calls, answer in one short spoken sentence that says where things went. Never say that something was saved unless record was called for it.`;

const ROUNDS = 4; // times a model may call functions before it has to answer
const WAIT_MS = 60000; // for one answer, which the first time includes loading the model
const KEPT = 8; // messages of the chat that go along each time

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

const tools = named(BASE).map((fn) => ({
  type: "function",
  function: { name: fn.name, description: fn.does, parameters: schemaOf(fn) },
}));
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
// A model that can't make a call often writes it out as its answer instead.
const writtenOut = (content: string) =>
  /<tool_call>|^\s*(```(json)?\s*)?\{\s*"(name|function|tool)"\s*:/.test(content);
const argsOf = (given: unknown) => {
  if (typeof given !== "string") return given;
  try {
    return JSON.parse(given);
  } catch {
    return {};
  }
};

export function makeBase(wanted: {
  watch: Watch;
  state: State;
  /** The Claude model that takes over, with the same instructions and functions. */
  fallback: () => Brain;
  url?: string;
  model?: string;
  waitMs?: number;
}): Brain {
  const { watch, state, url = config.base.url, model = config.base.model } = wanted;
  const history: ChatMessage[] = [];
  const stop = new AbortController();
  let other: Brain | undefined;

  // Asking a loaded model for another context size makes Ollama reload it, so it is asked for the size it has.
  async function size(signal: AbortSignal) {
    const loaded = (await (await fetch(`${url}/api/ps`, { signal })).json()) as {
      models?: { name: string; context_length?: number }[];
    };
    return loaded.models?.find((one) => one.name === model)?.context_length ?? 8192;
  }

  /** The local model's answer, after the functions it called. `made` counts the calls that worked. */
  async function local(text: string, made: { calls: number; said: string[] }) {
    const messages: Message[] = [
      { role: "system", content: BASE_INSTRUCTIONS },
      ...history.slice(-KEPT),
      { role: "user", content: text },
    ];
    watch({
      title: `Sent to ${model}`,
      text: `${messages.length} messages, and ${tools.length} functions it can call.`,
      raw: JSON.stringify({ messages, tools }, null, 2).slice(0, 8000),
    });
    state({ phase: "asked", detail: `Sent to ${model}. Nothing back yet.` });
    for (let round = 0; round <= ROUNDS; round++) {
      const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(wanted.waitMs ?? WAIT_MS)]);
      const response = await fetch(`${url}/api/chat`, {
        method: "POST",
        signal,
        body: JSON.stringify({
          model,
          stream: false,
          think: false,
          keep_alive: "5m",
          options: { num_ctx: await size(signal) },
          messages,
          tools,
        }),
      });
      const answer = (await response.json().catch(() => ({}))) as Answer;
      if (!response.ok || answer.error)
        throw new Error(answer.error ?? `Ollama answered HTTP ${response.status}`);
      const calls = answer.message?.tool_calls ?? [];
      const content = (answer.message?.content ?? "").trim();
      watch({
        title: calls.length ? `It asks for ${calls.length} function calls` : "Whole reply is back",
        text: `${content}\n\nRead ${answer.prompt_eval_count ?? 0} tokens, wrote ${answer.eval_count ?? 0}.`,
        raw: JSON.stringify(answer, null, 2).slice(0, 8000),
        tokens: { read: answer.prompt_eval_count ?? 0, wrote: answer.eval_count ?? 0 },
      });
      if (!calls.length) {
        if (writtenOut(content))
          throw new Error(`${model} wrote a function call out as words, in place of making it.`);
        return content || made.said.at(-1) || "Done.";
      }
      state({ phase: "writing", detail: "It is calling functions." });
      messages.push({ role: "assistant", content, tool_calls: calls });
      for (const call of calls) {
        const { name } = call.function;
        const args = argsOf(call.function.arguments);
        const result = callFn(name, args, BASE);
        watch({
          title: `It called ${name}`,
          text: `${JSON.stringify(args)}\n\n${result.text}`,
          called: { name, args, ok: result.ok },
        });
        if (result.ok) made.calls++;
        made.said.push(result.text);
        messages.push({ role: "tool", tool_name: name, content: result.text });
      }
    }
    return made.said.at(-1) ?? "Done.";
  }

  return {
    get label() {
      return other ? `Base: ${other.label}` : `Base: ${model} in Ollama, calling functions`;
    },
    context: history,
    async reply(text) {
      let reply: string;
      if (other) reply = await other.reply(text);
      else {
        const made = { calls: 0, said: [] as string[] };
        try {
          reply = await local(text, made);
        } catch (error) {
          if (stop.signal.aborted) throw error;
          const why = messageOf(error);
          watch({ title: "The local model did not manage", text: why });
          // What it already filed stays filed, so nothing is asked twice.
          if (made.calls) reply = made.said.at(-1) ?? "Done.";
          else {
            other = wanted.fallback();
            state({ phase: "asked", detail: "The local model did not manage. Claude has it now." });
            reply = `The local model did not manage, so Claude is filing from now on. ${await other.reply(text)}`;
          }
        }
      }
      history.push({ role: "user", content: text }, { role: "assistant", content: reply });
      return reply;
    },
    close() {
      stop.abort();
      other?.close();
    },
  };
}
