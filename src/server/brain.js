// The "thinking" step. None of the brains can read files or do anything: words go in, words come out.
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createInterface } from "node:readline";
import { config } from "./config.js";

// Claude Code runs in this folder, which stays empty.
mkdirSync(config.workspace, { recursive: true });

export const BRAINS = {
  claude: { name: "Claude", models: config.claude.models },
  echo: { name: "Echo (no model)", models: [] },
};

export function makeBrain({ brain, model, instructions }) {
  if (brain === "echo")
    return { label: "Echo", context: [], reply: async (text) => `I heard: ${text}`, close() {} };
  return claude(model, instructions);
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
