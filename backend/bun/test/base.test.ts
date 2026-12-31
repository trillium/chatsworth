import { afterAll, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeBase } from "../base.ts";
import { type Brain, makeBrain } from "../brain.ts";
import { config } from "../config.ts";
import { BASE, PLANNER } from "../functions.ts";
import { type Called, logLine } from "../log.ts";
import { readKept } from "../records.ts";
import { type Asked, filing, standInOllama } from "./stand-ins/ollama.ts";

const folder = mkdtempSync(join(tmpdir(), "chatsworth-"));
config.records = join(folder, "records.jsonl");
config.log = join(folder, "log.jsonl");
// Claude Code's place is taken by a stand-in, which calls the real door.
config.claude.command = join(folder, "claude");
const standIn = join(import.meta.dir, "stand-ins", "claude.ts");
writeFileSync(config.claude.command, `#!/bin/sh\nexec "${process.execPath}" "${standIn}" "$@"\n`);
chmodSync(config.claude.command, 0o755);

const open: { stop?(): void; close?(): void }[] = [];
afterAll(() => {
  for (const one of open) (one.stop ?? one.close)?.();
});
beforeEach(() => {
  rmSync(config.records, { force: true });
  rmSync(config.log, { force: true });
});

/** A base brain on a stand-in local model, with what it called and whether the fallback was used. */
function base(answer?: Parameters<typeof standInOllama>[0], waitMs?: number) {
  const ollama = standInOllama(answer);
  const called: Called[] = [];
  const seen: string[] = [];
  let fellBack = 0;
  const other: Brain = {
    label: "the fallback",
    context: [],
    reply: async (text) => `Fallback filed: ${text}`,
    close() {},
  };
  const brain = makeBase({
    url: ollama.url,
    model: "stand-in",
    waitMs,
    state() {},
    watch({ title, called: one }) {
      seen.push(title);
      if (one) called.push(one);
    },
    fallback() {
      fellBack++;
      return other;
    },
  });
  open.push(ollama, brain);
  return { brain, ollama, called, seen, fellBack: () => fellBack };
}

test("the local model's call files what was said, and its result is the answer", async () => {
  const { brain, ollama, called, fellBack } = base();
  expect(await brain.reply("My cat needs a new bed.")).toBe("Filed under cats.");
  expect(readKept()).toMatchObject([{ topic: "cats", text: "My cat needs a new bed." }]);
  expect(called).toEqual([
    { name: "record", args: { text: "My cat needs a new bed.", topic: "cats" }, ok: true },
  ]);
  expect(fellBack()).toBe(0);
  expect(brain.label).toBe("Base: stand-in in Ollama, calling functions");
  const [first, second] = ollama.asked;
  expect(first?.tools?.map((tool) => tool.function.name)).toEqual(BASE);
  expect(second?.messages.at(-1)).toEqual({
    role: "tool",
    tool_name: "record",
    content: "Filed under cats.",
  });
});

test("it answers from what a function gave back", async () => {
  const spoken = (asked: Asked) =>
    asked.messages.at(-1)?.role === "tool"
      ? { content: "You have cats, with one thing in it." }
      : filing(asked);
  const { brain } = base(spoken);
  await brain.reply("My cat needs a new bed.");
  expect(await brain.reply("What do I have?")).toBe("You have cats, with one thing in it.");
  expect(brain.context.map((message) => message.role)).toEqual([
    "user",
    "assistant",
    "user",
    "assistant",
  ]);
});

test("a model that can't call functions hands over to the fallback, for the rest of the chat", async () => {
  const { brain, ollama, seen, fellBack } = base(() => ({
    error: "stand-in does not support tools",
  }));
  expect(await brain.reply("Buy seeds.")).toBe(
    "The local model did not manage, so Claude is filing from now on. Fallback filed: Buy seeds.",
  );
  expect(seen).toContain("The local model did not manage");
  expect(await brain.reply("And soil.")).toBe("Fallback filed: And soil.");
  expect(fellBack()).toBe(1);
  expect(ollama.asked.length).toBe(1); // the local model is not asked again
  expect(brain.label).toBe("Base: the fallback");
});

test("a call written out as words is no call, so the fallback takes it", async () => {
  const written = '{"name": "record", "arguments": {"text": "Buy seeds", "topic": "garden"}}';
  const { brain, fellBack } = base(() => ({ content: written }));
  expect(await brain.reply("Buy seeds.")).toMatch(/Fallback filed: Buy seeds\.$/);
  expect(fellBack()).toBe(1);
  expect(readKept()).toEqual([]);
});

test("a model that gives no answer in time hands over too", async () => {
  const { brain, fellBack } = base(async () => {
    await Bun.sleep(400);
    return {};
  }, 100);
  expect(await brain.reply("Buy seeds.")).toMatch(/Fallback filed: Buy seeds\.$/);
  expect(fellBack()).toBe(1);
});

test("what was already filed is not filed again when the model fails afterwards", async () => {
  const breaksAfter = (asked: Asked) =>
    asked.messages.at(-1)?.role === "tool" ? { error: "out of memory" } : filing(asked);
  const { brain, fellBack } = base(breaksAfter);
  expect(await brain.reply("Buy seeds.")).toBe("Filed under inbox.");
  expect(readKept().length).toBe(1);
  expect(fellBack()).toBe(0);
});

test("a function it has no right to is refused, and it is told so", async () => {
  const reaches = (asked: Asked) =>
    asked.messages.at(-1)?.role === "tool"
      ? { content: "I could not look that up." }
      : { calls: [["search_log", { words: "cow" }] as [string, object]] };
  const { brain, ollama, called } = base(reaches);
  expect(await brain.reply("What did I say about cows?")).toBe("I could not look that up.");
  expect(called).toMatchObject([{ name: "search_log", ok: false }]);
  expect(ollama.asked[1]?.messages.at(-1)?.content).toBe("There is no function named search_log.");
});

test("the fallback is a Claude model that files through the door", async () => {
  const called: Called[] = [];
  const ollama = standInOllama(() => ({ error: "stand-in does not support tools" }));
  config.base.url = ollama.url;
  const brain = makeBrain({
    brain: "base",
    instructions: "",
    watch: ({ called: one }) => one && called.push(one),
  });
  open.push(ollama, brain);
  expect(await brain.reply("My cat needs a new bed.")).toBe(
    "The local model did not manage, so Claude is filing from now on. Filed under cats.",
  );
  expect(readKept()).toMatchObject([{ topic: "cats", text: "My cat needs a new bed." }]);
  expect(called).toEqual([
    { name: "record", args: { text: "My cat needs a new bed.", topic: "cats" }, ok: true },
  ]);
  expect(brain.label).toBe(
    `Base: Claude (${config.base.fallback}), through Claude Code on the server`,
  );
});

test("the planner looks into the log through the door, and files nothing", async () => {
  logLine({ call: "a", u: 1, who: "you", text: "What does a cow eat?", kind: "talk" });
  const called: Called[] = [];
  const brain = makeBrain({
    brain: "claude",
    model: config.smart.model,
    instructions: "",
    functions: PLANNER,
    watch: ({ called: one }) => one && called.push(one),
  });
  open.push(brain);
  expect(await brain.reply("Look in the log for a cow.")).toMatch(
    /^1 place in the log mentions cow\.\n1: On \w+ \d+, you said: What does a cow eat\?$/,
  );
  expect(called).toEqual([{ name: "search_log", args: { words: "cow" }, ok: true }]);
  expect(await brain.reply("File this under cats.")).toMatch(/^Stand-in \w+ heard: File this/);
  expect(readKept()).toEqual([]);
});

test("a Claude brain without functions gets no door", async () => {
  const brain = makeBrain({ brain: "claude", model: "haiku", instructions: "" });
  open.push(brain);
  expect(await brain.reply("File this under cats.")).toBe(
    "Stand-in haiku heard: File this under cats.",
  );
  expect(readKept()).toEqual([]);
});
