import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { config } from "../config.ts";
import { DOOR_FILE, serve } from "../door.ts";
import type { Fn } from "../functions.ts";
import { readKept } from "../records.ts";

const folder = mkdtempSync(join(tmpdir(), "chatsworth-"));
config.records = join(folder, "records.jsonl");
config.log = join(folder, "log.jsonl");

/** What a door answers, as far as these tests read it. */
type Answer = {
  id: number;
  error?: { code: number };
  result?: {
    tools?: { name: Fn["name"]; inputSchema: { required: string[] } }[];
    isError?: boolean;
    [more: string]: unknown;
  };
};

// One side of a door: each thing asked gets the next line that comes back.
function open(allowed: string[]) {
  const [input, output] = [new PassThrough(), new PassThrough()];
  serve(allowed, input, output);
  let id = 0;
  return (method: string, params: object = {}) =>
    new Promise<Answer>((resolve) => {
      output.once("data", (line) => resolve(JSON.parse(String(line))));
      input.write(`${JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params })}\n`);
    });
}

test("it greets Claude Code in the version it was asked in, and lists only what it was given", async () => {
  const ask = open(["record", "topics"]);
  const hello = await ask("initialize", { protocolVersion: "2025-03-26" });
  expect(hello.result).toMatchObject({
    protocolVersion: "2025-03-26",
    capabilities: { tools: {} },
    serverInfo: { name: "chatsworth" },
  });
  const { tools = [] } = (await ask("tools/list")).result ?? {};
  expect(tools.map((tool) => tool.name)).toEqual(["record", "topics"]);
  expect(tools[0]?.inputSchema.required).toEqual(["text", "topic"]);
});

test("a call runs the function, and one that was not given is refused", async () => {
  const ask = open(["record"]);
  const filed = await ask("tools/call", {
    name: "record",
    arguments: { text: "Buy seeds", topic: "garden" },
  });
  expect(filed.result).toEqual({
    content: [{ type: "text", text: "Filed under garden." }],
    isError: false,
  });
  expect(readKept()).toMatchObject([{ topic: "garden", text: "Buy seeds" }]);
  const refused = await ask("tools/call", { name: "search_log", arguments: { words: "cow" } });
  expect(refused.result?.isError).toBe(true);
  expect((await ask("resources/list")).error?.code).toBe(-32601);
});

test("started as a program, it writes to the files it is told of and prints only answers", async () => {
  const records = join(folder, "own-records.jsonl");
  const door = Bun.spawn([process.execPath, DOOR_FILE, "record"], {
    stdin: "pipe",
    stdout: "pipe",
    env: { ...process.env, CHATSWORTH_RECORDS: records },
  });
  const say = (id: number, method: string, params: object) =>
    door.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  say(1, "initialize", {});
  door.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
  say(2, "tools/call", { name: "record", arguments: { text: "Buy seeds", topic: "garden" } });
  door.stdin.end();
  const lines = (await new Response(door.stdout).text()).trim().split("\n");
  expect(lines.map((line) => JSON.parse(line).id)).toEqual([1, 2]);
  expect(await Bun.file(records).text()).toMatch(/"topic":"garden"/);
});
