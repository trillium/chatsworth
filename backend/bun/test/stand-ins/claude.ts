// A stand-in for Claude Code, for tests: it reads what brain.ts writes to Claude Code and answers in the same lines.
// Given a door, it calls a function there for words that ask for one, as a model would.
import { type ChildProcess, spawn } from "node:child_process";
import { createInterface } from "node:readline";

const flag = (name: string) => process.argv[process.argv.indexOf(name) + 1] ?? "";
const model = flag("--model");
const instructions = flag("--system-prompt");
const allowed = process.argv.includes("--allowedTools") ? flag("--allowedTools").split(",") : [];
// Like Claude Code, it opens no door in safe mode, whatever the command line names.
const servers: Record<string, { command: string; args: string[]; env: Record<string, string> }> =
  process.argv.includes("--mcp-config") && !process.argv.includes("--safe-mode")
    ? JSON.parse(flag("--mcp-config")).mcpServers
    : {};
const [name = "", door] = Object.entries(servers)[0] ?? [];

const print = (line: object) => console.log(JSON.stringify(line));
const event = (body: object) => print({ type: "stream_event", event: body });

// The door, opened when it is first needed. One answer comes back for each thing asked.
let child: ChildProcess | undefined;
const waiting = new Map<
  number,
  (result: { content: { text: string }[]; isError: boolean }) => void
>();
let asked = 0;
function ask(method: string, params: object) {
  if (!child && door) {
    child = spawn(door.command, door.args, {
      env: { ...process.env, ...door.env },
      stdio: ["pipe", "pipe", "inherit"],
    });
    if (child.stdout)
      createInterface({ input: child.stdout }).on("line", (line) => {
        const { id, result } = JSON.parse(line);
        waiting.get(id)?.(result);
        waiting.delete(id);
      });
  }
  const id = ++asked;
  child?.stdin?.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  return new Promise<{ content: { text: string }[]; isError: boolean }>((resolve) =>
    waiting.set(id, resolve),
  );
}

/** Which function these words ask for, if the stand-in may call it. */
function wanted(text: string): [fn: string, args: object] | undefined {
  const can = (fn: string) => allowed.includes(`mcp__${name}__${fn}`);
  const looked = /log for (?:an? |the )?(\w+)/i.exec(text)?.[1];
  if (looked && can("search_log")) return ["search_log", { words: looked }];
  if (can("record")) return ["record", { text, topic: /cat/i.test(text) ? "cats" : "inbox" }];
}

let started = false;
let calls = 0;
createInterface({ input: process.stdin }).on("line", async (line) => {
  const text: string = JSON.parse(line).message.content;
  if (!started) {
    started = true;
    if (door) await ask("initialize", { protocolVersion: "2025-06-18" });
    print({
      type: "system",
      subtype: "init",
      model,
      claude_code_version: "stand-in",
      tools: allowed,
      mcp_servers: door ? [{ name, status: "connected" }] : [],
    });
  }
  print({ type: "system", subtype: "status", status: "requesting" });
  // As from Anthropic: each time it is asked tells what it read, and the result adds all of those up.
  const asks = [30];
  const reads = (input_tokens: number) =>
    event({ type: "message_start", message: { usage: { input_tokens } } });
  reads(30);
  const call = wanted(text);
  let reply = `Stand-in ${model} heard: ${text}`;
  const handed = instructions.split("the person said:").length - 1;
  if (handed) reply += ` I was handed ${handed} turns of the log.`;
  if (call) {
    const [fn, input] = call;
    const id = `call-${++calls}`;
    event({ type: "content_block_start", content_block: { type: "tool_use" } });
    print({
      type: "assistant",
      message: { content: [{ type: "tool_use", id, name: `mcp__${name}__${fn}`, input }] },
    });
    const { content, isError } = await ask("tools/call", { name: fn, arguments: input });
    print({
      type: "user",
      message: { content: [{ type: "tool_result", tool_use_id: id, is_error: isError, content }] },
    });
    reply = content.map((piece) => piece.text).join("");
    event({ type: "message_delta", usage: { output_tokens: 9 } });
    asks.push(50);
    reads(50);
  }
  event({ type: "content_block_start", content_block: { type: "text" } });
  event({ type: "content_block_delta", delta: { type: "text_delta", text: reply } });
  event({ type: "message_delta", usage: { output_tokens: 9 } });
  print({
    type: "result",
    subtype: "success",
    is_error: false,
    result: reply,
    usage: {
      input_tokens: asks.reduce((sum, one) => sum + one, 0),
      output_tokens: 9 * asks.length,
    },
    modelUsage: { [model]: { contextWindow: 200_000 }, helper: { contextWindow: 1000 } },
  });
});
process.stdin.on("end", () => {
  child?.kill();
  process.exit(0);
});
