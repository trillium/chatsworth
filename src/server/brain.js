// The "thinking" step. None of the brains can read files or do anything: words go in, words come out.
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { config } from "./config.js";

// Claude Code runs in this folder, which stays empty.
mkdirSync(config.workspace, { recursive: true });

export const BRAINS = {
  claude: { name: "Claude", models: config.claude.models },
  local: { name: "Local model", models: config.ollama.models },
  tiny: { name: "Tiny model", models: config.tiny.models, marks: false }, // too small to use the marks between parts
  echo: { name: "Echo (no model)", models: [] },
};

// Text for the page's brain side. Signatures are long sealed blobs, so they are left out.
const show = (d) =>
  JSON.stringify(d, (k, v) => (k === "signature" && v ? "(sealed, left out)" : v), 2).slice(
    0,
    8000,
  );

// state({ phase, detail? }) says what it is really doing: line, loading, reading, asked, thinking or writing.
// watch({ title, text?, raw? }) tells the page each thing that goes into or comes out of the brain.
export function makeBrain({ brain, model, instructions, watch = () => {}, state = () => {} }) {
  if (brain === "echo")
    return {
      label: "Echo",
      context: [],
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
      where: config.tiny.ssh ? "the second computer" : "the server",
      before: tunnel,
      many: true,
      options: { num_predict: 80, repeat_penalty: 1.2, num_ctx: 4096 },
    });
  return brain === "local"
    ? local(model, instructions, watch, state)
    : claude(model, instructions, watch, state);
}

// One Claude Code process per call: it keeps the conversation. No tools, no connectors, nothing saved.
function claude(model, instructions, watch, state) {
  const m = BRAINS.claude.models.includes(model) ? model : BRAINS.claude.models[0];
  const args = [
    "-p",
    "--safe-mode",
    "--tools",
    "",
    "--strict-mcp-config",
    "--setting-sources",
    "",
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
  const child = spawn(config.claude.command, args, {
    cwd: config.workspace,
    stdio: ["pipe", "pipe", "pipe"],
  });
  let closing = false,
    thought = "";
  watch({
    title: "Started Claude Code on the server",
    text: `One program for this whole call (process ${child.pid}), in the empty folder ${config.workspace}.`,
    raw: `claude ${args.map((a) => (/^[\w./-]+$/.test(a) ? a : JSON.stringify(a))).join(" ")}`,
  });
  let waiting,
    known = false;
  let problem = "";
  const history = []; // what Claude Code is keeping, mirrored so the page can show it
  const fail = (why) => {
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
    let d;
    try {
      d = JSON.parse(line);
    } catch {
      return;
    }
    const event = d.type === "stream_event" ? d.event : undefined;
    const starts = event?.type === "content_block_start" ? event.content_block?.type : undefined;
    if (event?.delta?.type === "text_delta") waiting?.delta(event.delta.text);
    if (event?.delta?.type === "thinking_delta") thought += event.delta.thinking ?? "";
    if (d.subtype === "init" && !known) {
      known = true;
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
    if (d.type === "result") {
      const u = d.usage ?? {},
        hidden = u.output_tokens_details?.thinking_tokens;
      const read =
        (u.input_tokens ?? 0) +
        (u.cache_creation_input_tokens ?? 0) +
        (u.cache_read_input_tokens ?? 0);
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

// A model in Ollama on the server. We send the whole conversation every turn.
const LINE_MS = 20000,
  READ_MS = 30000,
  FIRST_MS = 60000; // how long to wait in line, once loaded, and in all
function local(
  model,
  instructions,
  watch,
  state,
  {
    url = config.ollama.url,
    models = BRAINS.local.models,
    where = "the server",
    before,
    many,
    options = {},
  } = {},
) {
  const m = models.includes(model) ? model : models[0];
  const history = [];
  const stop = new AbortController();
  const loaded = async () =>
    (await (await fetch(`${url}/api/ps`, { signal: stop.signal })).json()).models ?? [];
  // Asking a loaded model for another context size makes Ollama reload it, after every other job on it ends.
  const chat = async (body, signal = stop.signal) => {
    const size = (await loaded()).find((x) => x.name === m)?.context_length ?? 8192;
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
  Promise.resolve(before?.())
    .then(loaded)
    .then(
      (all) =>
        (all.length && !many) || chat({ stream: false, messages: [] }).then((r) => r.arrayBuffer()),
    )
    .catch(() => {});
  // Until the first word, ask Ollama once a second what it has loaded, and give up rather than wait forever.
  function watchLine(give) {
    const from = Date.now();
    let lineFrom, readFrom;
    const look = async () => {
      let all;
      try {
        all = await loaded();
      } catch {
        return;
      }
      if (!timer) return;
      const other = all.find((x) => x.name !== m),
        mine = all.some((x) => x.name === m);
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
        give(`The server is busy with ${other.name}, so ${m} never started.`);
      else if (readFrom && Date.now() - readFrom > READ_MS)
        give(
          `${m} is loaded, but gave no words in ${READ_MS / 1000} seconds. Other jobs are probably using it.`,
        );
      else if (Date.now() - from > FIRST_MS)
        give(`${m} gave no words in ${FIRST_MS / 1000} seconds.`);
    };
    let timer = setInterval(look, 1000);
    void look();
    return () => {
      clearInterval(timer);
      timer = undefined;
    };
  }
  return {
    label: `${m} in Ollama on ${where}`,
    context: history,
    async reply(text, delta = () => {}) {
      const messages = [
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
      let busy,
        reply = "";
      const settled = watchLine((why) => {
        busy = Object.assign(new Error(why), { busy: true });
        mine.abort();
      });
      try {
        await before?.();
        const response = await chat(
          { stream: true, messages },
          AbortSignal.any([stop.signal, mine.signal]),
        );
        if (!response.ok) throw new Error(`Ollama answered HTTP ${response.status}`);
        for await (const line of createInterface({ input: Readable.fromWeb(response.body) })) {
          const d = JSON.parse(line);
          if (d.error) throw new Error(d.error);
          const piece = d.message?.content ?? "";
          if (piece) {
            if (!reply) {
              settled();
              state({ phase: "writing", detail: "Words are coming out." });
            }
            reply += piece;
            delta(piece);
          }
          if (d.done)
            watch({
              title: "Whole reply is back",
              text: `${reply}\n\nRead ${d.prompt_eval_count ?? 0} tokens, wrote ${d.eval_count ?? 0}.`,
              raw: show(d),
              tokens: {
                read: d.prompt_eval_count ?? 0,
                wrote: d.eval_count ?? 0,
                perSecond: d.eval_duration ? d.eval_count / (d.eval_duration / 1e9) : 0,
                loadMs: (d.load_duration ?? 0) / 1e6,
              },
            });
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
let pipe;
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
