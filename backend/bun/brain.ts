// The "thinking" step. None of the brains can read files or run anything: words go in, words come out.
// The base level and the planner can also call the functions in functions.ts, and nothing else.
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import type {
  BrainId,
  Brains,
  ChatMessage,
  Connected,
  Phase,
  Tokens,
} from "../../contract/messages.ts";
import { BASE_INSTRUCTIONS, makeBase } from "./base.ts";
import { config } from "./config.ts";
import { DOOR, DOOR_FILE } from "./door.ts";
import { BASE, runCall, type ToolCall, toolsOf } from "./functions.ts";
import { hostedEpoch, hostedOn, startHosted, strongestLocal } from "./hosted.ts";
import type { Called } from "./log.ts";
import { BREAK } from "./parts.ts";
import { CAN_LOOK } from "./planner.ts";

// Claude Code runs in this folder, which stays empty.
mkdirSync(config.workspace, { recursive: true });

export const BRAINS: Brains = {
  claude: { name: "Claude", models: config.claude.models },
  base: { name: "Base (files what you say)", models: [], marks: false }, // its answers are a sentence long
  local: { name: "Local model", models: config.ollama.models },
  tiny: { name: "Tiny model", models: config.tiny.models, marks: false }, // too small to use the marks between parts
  mate: { name: "First mate", models: [] }, // asked through the app that holds the call, in call.ts
  echo: { name: "Echo (no model)", models: [] },
};

/** Tells the page each thing that goes into or comes out of the brain. */
export type Watch = (seen: {
  title: string;
  text?: string;
  raw?: string;
  tokens?: Tokens;
  /** A function the brain called, and what the function answered. */
  called?: Called;
  answered?: string;
}) => void;
/** Says what the brain is really doing; an empty one is only a sign of life. */
export type State = (now: { phase?: Phase; detail?: string }) => void;
type Delta = (piece: string) => void;

export type Brain = {
  label: string;
  /** What was said so far in this chat. */
  context: ChatMessage[];
  /** Whether the brain remembers the chat itself, so only the newest words are sent. */
  keepsChat?: boolean;
  /** The models behind it, and how full the context of each is. */
  connected(): Connected[];
  reply(text: string, delta?: Delta): Promise<string>;
  close(): void;
};

/** The model has other work, and never started on this. */
export class BusyError extends Error {}

// Text for the page's brain side. Signatures are long sealed blobs, so they are left out.
const show = (d: unknown) =>
  JSON.stringify(d, (k, v) => (k === "signature" && v ? "(sealed, left out)" : v), 2).slice(
    0,
    8000,
  );

export function makeBrain(wanted: {
  brain: BrainId;
  model?: string;
  instructions: string;
  /** The functions a Claude model may call, by name. */
  functions?: string[];
  watch?: Watch;
  state?: State;
}): Brain {
  const { brain, model, instructions, functions, watch = () => {}, state = () => {} } = wanted;
  if (brain === "base")
    return makeBase({
      watch,
      state,
      fallback: (hear) => standsIn(hear, state),
      standsIn: () => (hostedOn() ? "Claude" : "another local model"),
    });
  if (brain === "mate")
    return {
      label: "Your first mate",
      context: [],
      keepsChat: true,
      connected: () => [],
      close() {},
      reply: () => Promise.reject(new Error("The first mate is asked by the call.")),
    };
  if (brain === "echo")
    return {
      label: "Echo",
      context: [],
      connected: () => [],
      close() {},
      async reply(text) {
        watch({ title: "Echo", text: "No model here. It only repeats your words." });
        return `I heard: ${text}`;
      },
    };
  if (brain === "tiny")
    return local(model, instructions, watch, state, {
      url: config.tiny.url,
      models: BRAINS.tiny.models,
      as: "tiny",
      where: config.tiny.ssh ? "the second computer" : "the server",
      before: tunnel,
      many: true,
      options: { num_predict: 80, repeat_penalty: 1.2, num_ctx: 4096 },
    });
  // The planner's model is the largest in Ollama, which the settings' list need not hold.
  if (brain === "local")
    return local(model, instructions, watch, state, {
      models: [...BRAINS.local.models, strongestLocal()],
      functions,
    });
  return claude(model, instructions, watch, state, functions);
}

/** What stands by for the base level: Claude while hosted models are on, and a local model filing by itself while
 * they are off. It follows the switch at each reply, and a hosted chat that the switch ended starts again. */
function standsIn(watch: Watch, state: State): Brain {
  let hosted: { brain: Brain; epoch: number } | undefined;
  let home: Brain | undefined;
  const now = () => {
    if (hostedOn()) {
      if (hosted && hosted.epoch !== hostedEpoch()) {
        hosted.brain.close();
        hosted = undefined;
      }
      hosted ??= {
        brain: claude(config.base.fallback, BASE_INSTRUCTIONS, watch, state, BASE),
        epoch: hostedEpoch(),
      };
      return hosted.brain;
    }
    hosted?.brain.close();
    hosted = undefined;
    home ??= makeBase({ watch, state, url: config.ollama.url, model: strongestLocal() });
    return home;
  };
  return {
    get label() {
      return (hostedOn() ? hosted?.brain.label : home?.label.replace(/^Base: /, "")) ?? "Stand-in";
    },
    context: [],
    connected: () => (hosted?.brain ?? home)?.connected() ?? [],
    reply: (text, delta) => now().reply(text, delta),
    close() {
      hosted?.brain.close();
      home?.close();
    },
  };
}

// What a function answered, which comes as words or as a list of pieces of them.
const said = (content: unknown) =>
  Array.isArray(content)
    ? content.map((piece: { text?: string }) => piece.text ?? "").join("")
    : String(content ?? "");

const pick = (models: string[], wanted?: string) =>
  wanted && models.includes(wanted) ? wanted : (models[0] ?? "");

// One Claude Code process per call: it keeps the conversation. No tools and nothing saved. Its only connector is the
// door to this page's functions, and only when it was given some to call.
// Safe mode turns off every connector, the door on the command line too. So a brain with functions runs without
// it, and with each thing safe mode would have kept out turned off by name: tools, settings, other connectors,
// skills and commands, and Claude Code's own memory of the folder.
const NOTHING_ELSE = ["--tools", "", "--strict-mcp-config", "--setting-sources", ""];
type Usage = {
  input_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  output_tokens?: number;
  output_tokens_details?: { thinking_tokens?: number };
};
const readOf = (u: Usage) =>
  (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
/** The parts read here of what Claude Code prints, one JSON object per line. */
type ClaudeLine = {
  type?: string;
  subtype?: string;
  status?: string;
  model?: string;
  claude_code_version?: string;
  tools?: unknown[];
  mcp_servers?: unknown[];
  message?: {
    content?: {
      type?: string;
      id?: string;
      name?: string;
      input?: unknown;
      tool_use_id?: string;
      is_error?: boolean;
      content?: unknown;
    }[];
  };
  event?: {
    type?: string;
    message?: { usage?: Usage };
    usage?: Usage;
    content_block?: { type?: string };
    delta?: { type?: string; text?: string; thinking?: string };
  };
  is_error?: boolean;
  result?: string;
  usage?: Usage;
  /** For each model that was asked, by its full name. */
  modelUsage?: Record<string, { contextWindow?: number }>;
};

function claude(
  model: string | undefined,
  instructions: string,
  watch: Watch,
  state: State,
  functions: string[] = [],
): Brain {
  const m = pick([...BRAINS.claude.models, config.smart.model, config.base.fallback], model);
  // The door runs beside Claude Code and writes to the same files as this page.
  const door = {
    command: process.execPath,
    args: [DOOR_FILE, ...functions],
    env: { CHATSWORTH_LOG: config.log, CHATSWORTH_RECORDS: config.records },
  };
  const calls = functions.length
    ? [
        "--mcp-config",
        JSON.stringify({ mcpServers: { [DOOR]: door } }),
        "--allowedTools",
        functions.map((name) => `mcp__${DOOR}__${name}`).join(","),
      ]
    : [];
  const args = [
    "-p",
    ...(functions.length ? ["--disable-slash-commands"] : ["--safe-mode"]),
    ...NOTHING_ELSE,
    ...calls,
    "--no-session-persistence",
    "--model",
    m,
    "--system-prompt",
    instructions,
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--include-partial-messages",
    "--verbose",
  ];
  const child = startHosted(args, {
    cwd: config.workspace,
    env: functions.length ? { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" } : process.env,
  });
  let closing = false;
  let thought = "";
  watch({
    title: "Started Claude Code on the server",
    text: `One program for this whole call (process ${child.pid}), in the empty folder ${config.workspace}.`,
    raw: `claude ${args.map((a) => (/^[\w./-]+$/.test(a) ? a : JSON.stringify(a))).join(" ")}`,
  });
  let known = false;
  let fullName = "";
  // A turn that calls functions asks the model several times, and its usage adds those up. The context holds only what
  // the last one read and wrote.
  let lastRead = 0;
  let used: number | undefined;
  let room: number | undefined;
  let waiting:
    | {
        text: string;
        delta: Delta;
        resolve(reply: string): void;
        reject(error: Error): void;
      }
    | undefined;
  let problem = "";
  const history: ChatMessage[] = []; // what Claude Code is keeping, mirrored so the page can show it
  const asked = new Map<string, { name: string; args: unknown }>(); // function calls that have no answer yet
  const fail = (why: string) => {
    waiting?.reject(new Error(why));
    waiting = undefined;
  };
  child.on("error", (e) => {
    problem = e.message;
    fail(problem);
  });
  child.on("exit", (code) => {
    watch({
      title: closing
        ? "Claude Code closed. This chat is gone."
        : `Claude Code stopped (exit ${code})`,
    });
    problem ||= `Claude Code stopped (exit ${code})`;
    fail(problem);
  });
  child.stdin.on("error", () => {});
  child.stderr.on("data", (d) => console.error(`claude: ${String(d).slice(0, 300)}`));
  createInterface({ input: child.stdout }).on("line", (line) => {
    let d: ClaudeLine;
    try {
      d = JSON.parse(line);
    } catch {
      return;
    }
    const event = d.type === "stream_event" ? d.event : undefined;
    const starts = event?.type === "content_block_start" ? event.content_block?.type : undefined;
    if (event?.type === "message_start") lastRead = readOf(event.message?.usage ?? {});
    if (event?.type === "message_delta" && lastRead)
      used = lastRead + (event.usage?.output_tokens ?? 0);
    if (event?.delta?.type === "text_delta") waiting?.delta(event.delta.text ?? "");
    if (event?.delta?.type === "thinking_delta") thought += event.delta.thinking ?? "";
    if (d.subtype === "init" && !known) {
      known = true;
      fullName = d.model ?? "";
      watch({
        title: "Claude Code is ready",
        text: `${d.model}, Claude Code ${d.claude_code_version}. Tools: ${d.tools?.length || "none"}. Connectors: ${d.mcp_servers?.length || "none"}.`,
      });
    }
    if (d.subtype === "status" && d.status === "requesting") {
      state({ phase: "asked", detail: "Sent to Anthropic. Nothing back yet." });
      watch({ title: "Sent to Anthropic, waiting" });
    }
    if (event?.type === "message_start")
      state({ phase: "reading", detail: "Anthropic has started on it." });
    if (event?.delta) state({});
    if (starts === "thinking") {
      thought = "";
      state({ phase: "thinking", detail: "Thinking before it answers. Its words stay hidden." });
      watch({ title: "Thinking before it answers" });
    }
    if (starts === "text") {
      if (thought) watch({ title: "What it thought", text: thought });
      thought = "";
      state({ phase: "writing", detail: "Words are coming out." });
      watch({ title: "Writing the reply" });
    }
    if (starts === "tool_use")
      state({ phase: "writing", detail: "It is calling a function of this page." });
    for (const block of d.message?.content ?? []) {
      if (d.type === "assistant" && block.type === "tool_use" && block.id)
        asked.set(block.id, {
          name: String(block.name).replace(`mcp__${DOOR}__`, ""),
          args: block.input,
        });
      const id = d.type === "user" && block.type === "tool_result" ? block.tool_use_id : undefined;
      const call = asked.get(id ?? "");
      if (!id || !call) continue;
      asked.delete(id);
      watch({
        title: `It called ${call.name}`,
        text: `${JSON.stringify(call.args)}\n\n${said(block.content)}`,
        called: { ...call, ok: !block.is_error },
        answered: said(block.content),
      });
    }
    if (d.type === "result") {
      const u = d.usage ?? {};
      const hidden = u.output_tokens_details?.thinking_tokens;
      const read = readOf(u);
      if (!lastRead && read) used = read + (u.output_tokens ?? 0);
      room = d.modelUsage?.[fullName]?.contextWindow ?? room;
      watch({
        title: d.is_error ? "Came back with an error" : "Whole reply is back",
        text: `${d.result ?? ""}\n\nRead ${read} tokens, ${u.cache_read_input_tokens ?? 0} of them from the cache, wrote ${u.output_tokens ?? 0}${hidden ? `, of which ${hidden} were thinking` : ""}.`,
        raw: show(d),
        tokens: {
          read,
          cached: u.cache_read_input_tokens ?? 0,
          wrote: u.output_tokens ?? 0,
          thinking: hidden ?? 0,
        },
      });
    }
    if (d.type !== "result" || !waiting) return;
    if (d.is_error) return fail(String(d.result || d.subtype));
    history.push(
      { role: "user", content: waiting.text },
      { role: "assistant", content: String(d.result) },
    );
    waiting.resolve(String(d.result));
    waiting = undefined;
  });
  return {
    keepsChat: true,
    label: `Claude (${m}), through Claude Code on the server`,
    context: history,
    connected: () => [{ brain: "claude", model: m, front: true, used, room }],
    reply(text, delta = () => {}) {
      if (problem) return Promise.reject(new Error(problem));
      return new Promise((resolve, reject) => {
        waiting = { resolve, reject, delta, text };
        const message = { type: "user", message: { role: "user", content: text } };
        watch({ title: "Your words go in", text, raw: show(message) });
        child.stdin.write(`${JSON.stringify(message)}\n`);
      });
    },
    close() {
      closing = true;
      child.stdin.end();
      child.kill();
    },
  };
}

// How long to wait in line, once loaded, and in all.
const LINE_MS = 20000;
const READ_MS = 30000;
const FIRST_MS = 60000;

type LoadedModel = { name: string; context_length?: number };
/** The parts read here of what Ollama streams, one JSON object per line. */
type OllamaLine = {
  error?: string;
  message?: { content?: string; tool_calls?: ToolCall[] };
  done?: boolean;
  prompt_eval_count?: number;
  eval_count?: number;
  eval_duration?: number;
  load_duration?: number;
};
type LocalOptions = {
  url?: string;
  models?: string[];
  /** Which brain this is. */
  as?: BrainId;
  where?: string;
  /** Runs before each request, to bring the server within reach. */
  before?: () => Promise<void>;
  /** Whether the server keeps several models loaded at once. */
  many?: boolean;
  options?: Record<string, number>;
  /** Functions it may call, by name, before it answers. */
  functions?: string[];
};

const CALL_ROUNDS = 3; // times a model may ask for functions before it must answer

// A model in Ollama on the server. We send the whole conversation every turn.
function local(
  model: string | undefined,
  instructions: string,
  watch: Watch,
  state: State,
  {
    url = config.ollama.url,
    models = BRAINS.local.models,
    as = "local",
    where = "the server",
    before,
    many,
    options = {},
    functions = [],
  }: LocalOptions = {},
): Brain {
  const m = pick(models, model);
  const tools = toolsOf(functions);
  let noTools = false; // the model said that it cannot call functions
  const history: ChatMessage[] = [];
  let used: number | undefined;
  let room: number | undefined;
  const stop = new AbortController();
  const loaded = async (): Promise<LoadedModel[]> => {
    const response = await fetch(`${url}/api/ps`, { signal: stop.signal });
    return ((await response.json()) as { models?: LoadedModel[] }).models ?? [];
  };
  // Asking a loaded model for another context size makes Ollama reload it, after every other job on it ends.
  const chat = async (
    body: { stream: boolean; messages: unknown[]; tools?: unknown[] },
    signal = stop.signal,
  ) => {
    const size = (await loaded()).find((x) => x.name === m)?.context_length ?? 8192;
    room = options.num_ctx ?? size;
    return fetch(`${url}/api/chat`, {
      method: "POST",
      signal,
      body: JSON.stringify({
        model: m,
        keep_alive: "5m",
        think: false,
        options: { num_ctx: size, ...options },
        ...body,
      }),
    });
  };
  // Load it early, but only into an empty seat: a request that waits holds up everyone else's.
  const loadEarly = async () => {
    await before?.();
    if ((await loaded()).length && !many) return;
    await (await chat({ stream: false, messages: [] })).arrayBuffer();
  };
  loadEarly().catch(() => {});
  // Until the first word, ask Ollama once a second what it has loaded, and give up rather than wait forever.
  function watchLine(give: (why: string) => void) {
    const from = Date.now();
    let lineFrom: number | undefined;
    let readFrom: number | undefined;
    const look = async () => {
      let all: LoadedModel[];
      try {
        all = await loaded();
      } catch {
        return;
      }
      if (!timer) return;
      const other = all.find((x) => x.name !== m);
      const mine = all.some((x) => x.name === m);
      if (mine) {
        lineFrom = undefined;
        readFrom ??= Date.now();
        state({
          phase: "reading",
          detail:
            "The model is loaded, but no words yet. It is reading, or sharing with other jobs.",
        });
      } else if (other && !many) {
        lineFrom ??= Date.now();
        state({
          phase: "line",
          detail: `Not started. The server is busy with ${other.name}, and it keeps one model loaded at a time.`,
        });
      } else {
        lineFrom = undefined;
        state({ phase: "loading", detail: "The model is being loaded into memory." });
      }
      if (lineFrom && Date.now() - lineFrom > LINE_MS)
        give(`The server is busy with ${other?.name}, so ${m} never started.`);
      else if (readFrom && Date.now() - readFrom > READ_MS)
        give(
          `${m} is loaded, but gave no words in ${READ_MS / 1000} seconds. Other jobs are probably using it.`,
        );
      else if (Date.now() - from > FIRST_MS)
        give(`${m} gave no words in ${FIRST_MS / 1000} seconds.`);
    };
    let timer: NodeJS.Timeout | undefined = setInterval(look, 1000);
    void look();
    return () => {
      clearInterval(timer);
      timer = undefined;
    };
  }
  return {
    label: `${m} in Ollama on ${where}`,
    context: history,
    connected: () => [{ brain: as, model: m, front: true, used, room }],
    async reply(text, delta = () => {}) {
      const messages: unknown[] = [
        { role: "system", content: instructions },
        ...history,
        { role: "user", content: text },
      ];
      watch({
        title: `Sent to ${m}`,
        text: `The whole call so far goes in every turn: ${messages.length} messages.`,
        raw: show(messages),
      });
      const mine = new AbortController();
      let busy: BusyError | undefined;
      let reply = "";
      const settled = watchLine((why) => {
        busy = new BusyError(why);
        mine.abort();
      });
      try {
        await before?.();
        const signal = AbortSignal.any([stop.signal, mine.signal]);
        // Every round is streamed with the functions offered. Calls end a round; words end the reply.
        for (let round = 0; ; round++) {
          const offer = tools.length && round < CALL_ROUNDS && !noTools;
          const response = await chat(
            { stream: true, messages, ...(offer ? { tools } : {}) },
            signal,
          );
          if (!response.ok || !response.body) {
            const why = await response.text().catch(() => "");
            // A model that cannot call functions answers again without them, and is not told that it has them.
            if (offer && /does not support tools/i.test(why)) {
              noTools = true;
              messages[0] = { role: "system", content: instructions.replace(CAN_LOOK, "") };
              continue;
            }
            throw new Error(`Ollama answered HTTP ${response.status}`);
          }
          const calls: ToolCall[] = [];
          const input = Readable.fromWeb(response.body as unknown as ReadableStream);
          for await (const line of createInterface({ input })) {
            const d: OllamaLine = JSON.parse(line);
            if (d.error) throw new Error(d.error);
            calls.push(...(d.message?.tool_calls ?? []));
            const piece = d.message?.content ?? "";
            if (piece) {
              if (!reply) {
                settled();
                state({ phase: "writing", detail: "Words are coming out." });
              }
              reply += piece;
              delta(piece);
            }
            if (d.done) {
              used = (d.prompt_eval_count ?? 0) + (d.eval_count ?? 0);
              watch({
                title: "Whole reply is back",
                text: `${reply}\n\nRead ${d.prompt_eval_count ?? 0} tokens, wrote ${d.eval_count ?? 0}.`,
                raw: show(d),
                tokens: {
                  read: d.prompt_eval_count ?? 0,
                  wrote: d.eval_count ?? 0,
                  perSecond: d.eval_duration ? (d.eval_count ?? 0) / (d.eval_duration / 1e9) : 0,
                  loadMs: (d.load_duration ?? 0) / 1e6,
                },
              });
            }
          }
          if (!calls.length) break;
          settled();
          state({ phase: "writing", detail: "It is calling functions." });
          // Words that came before a call were already sent on: they are kept, and a part ends them.
          if (reply) {
            reply += BREAK;
            delta(BREAK);
          }
          messages.push({ role: "assistant", content: "", tool_calls: calls });
          for (const call of calls) {
            const { name, text: said } = runCall(call, functions, m, watch);
            messages.push({ role: "tool", tool_name: name, content: said });
          }
        }
      } catch (error) {
        throw busy ?? error;
      } finally {
        settled();
      }
      history.push({ role: "user", content: text }, { role: "assistant", content: reply });
      return reply;
    },
    close() {
      stop.abort();
    },
  };
}

// The tiny model can live on a second computer whose Ollama listens only there: an SSH tunnel brings it here, one for the whole page.
let pipe: ChildProcess | undefined;
const tinyUp = () =>
  fetch(`${config.tiny.url}/api/version`, { signal: AbortSignal.timeout(2000) }).then(
    (r) => r.ok,
    () => false,
  );
async function tunnel() {
  if (!config.tiny.ssh || (await tinyUp())) return;
  if (!pipe) {
    const { port } = new URL(config.tiny.url);
    pipe = spawn(
      "ssh",
      [
        "-N",
        "-o",
        "BatchMode=yes",
        "-o",
        "ConnectTimeout=8",
        "-o",
        "ExitOnForwardFailure=yes",
        "-o",
        "ServerAliveInterval=15",
        "-L",
        `127.0.0.1:${port}:127.0.0.1:${port}`,
        config.tiny.ssh,
      ],
      { stdio: "ignore" },
    );
    const mine = pipe;
    for (const gone of ["exit", "error"])
      mine.on(gone, () => {
        if (pipe === mine) pipe = undefined;
      });
  }
  for (let i = 0; i < 20; i++) {
    if (await tinyUp()) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(
    "The second computer's model server didn't answer. Check that Ollama is running there.",
  );
}
process.on("exit", () => pipe?.kill());
