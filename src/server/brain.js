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
  echo: { name: "Echo (no model)", models: [] },
};

export function makeBrain({ brain, model, instructions }) {
  if (brain === "echo")
    return { label: "Echo", context: [], reply: async (text) => `I heard: ${text}`, close() {} };
  return brain === "local" ? local(model, instructions) : claude(model, instructions);
}

// One Claude Code process per call: it keeps the conversation. No tools, no connectors, nothing saved.
function claude(model, instructions) {
  const m = BRAINS.claude.models.includes(model) ? model : BRAINS.claude.models[0];
  const child = spawn(
    config.claude.command,
    [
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
    ],
    { cwd: config.workspace, stdio: ["pipe", "pipe", "pipe"] },
  );
  let waiting;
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
    if (d.type === "stream_event" && d.event?.delta?.type === "text_delta")
      waiting?.delta(d.event.delta.text);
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
    label: `Claude (${m}), through Claude Code on the server`,
    context: history,
    reply(text, delta = () => {}) {
      if (problem) return Promise.reject(new Error(problem));
      return new Promise((resolve, reject) => {
        waiting = { resolve, reject, delta, text };
        child.stdin.write(
          `${JSON.stringify({ type: "user", message: { role: "user", content: text } })}\n`,
        );
      });
    },
    close() {
      child.stdin.end();
      child.kill();
    },
  };
}

// A model in Ollama on the server. We send the whole conversation every turn.
function local(model, instructions) {
  const m = BRAINS.local.models.includes(model) ? model : BRAINS.local.models[0];
  const history = [];
  const stop = new AbortController();
  const chat = (body) =>
    fetch(`${config.ollama.url}/api/chat`, {
      method: "POST",
      signal: stop.signal,
      body: JSON.stringify({
        model: m,
        keep_alive: "5m",
        think: false,
        options: { num_ctx: 8192 },
        ...body,
      }),
    });
  chat({ stream: false, messages: [] })
    .then((r) => r.arrayBuffer())
    .catch(() => {}); // load it early
  return {
    label: `${m} in Ollama on the server`,
    context: history,
    async reply(text, delta = () => {}) {
      const messages = [
        { role: "system", content: instructions },
        ...history,
        { role: "user", content: text },
      ];
      const response = await chat({ stream: true, messages });
      if (!response.ok) throw new Error(`Ollama answered HTTP ${response.status}`);
      let reply = "";
      for await (const line of createInterface({ input: Readable.fromWeb(response.body) })) {
        const d = JSON.parse(line);
        if (d.error) throw new Error(d.error);
        const piece = d.message?.content ?? "";
        if (piece) {
          reply += piece;
          delta(piece);
        }
      }
      history.push({ role: "user", content: text }, { role: "assistant", content: reply });
      return reply;
    },
    close() {
      stop.abort();
    },
  };
}
