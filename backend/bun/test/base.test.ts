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
config.picks = join(folder, "picks.json");
writeFileSync(config.picks, JSON.stringify({ hosted: true })); // the Claude stand-in starts only while it is on
// Claude Code's place is taken by a stand-in, which calls the real door.
config.claude.command = join(folder, "claude");
const standIn = join(import.meta.dir, "stand-ins", "claude.ts");
writeFileSync(config.claude.command, `#!/bin/sh\nexec "${process.execPath}" "${standIn}" "$@"\n`);
chmodSync(config.claude.command, 0o755);
const CLAUDE = `Claude (${config.base.fallback}), through Claude Code on the server`;

const open: { stop?(): void; close?(): void }[] = [];
afterAll(() => {
  for (const one of open) (one.stop ?? one.close)?.();
});
beforeEach(() => {
  rmSync(config.records, { force: true });
  rmSync(config.log, { force: true });
});

/** A base brain on a stand-in local model, with what it called and how often the other brain was made. */
function base(
  answer?: Parameters<typeof standInOllama>[0],
  waitMs?: number,
  otherSays = (text: string) => `The other one heard: ${text}`,
) {
  const ollama = standInOllama(answer);
  const called: Called[] = [];
  const seen: string[] = [];
  let fellBack = 0;
  const other: Brain = {
    label: "the other one",
    context: [],
    connected: () => [{ brain: "claude", model: "haiku", front: true, used: 50, room: 100 }],
    reply: async (text) => otherSays(text),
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
const afterCalls = (asked: Asked) => asked.messages.at(-1)?.role === "tool";
const topicsCall = { calls: [["topics", {}] as [string, object]] };

test("the local model's call files what was said, and its result is the answer", async () => {
  const { brain, ollama, called, fellBack } = base();
  expect(await brain.reply("My cat needs a new bed.")).toBe("Filed under cats.");
  expect(readKept()).toMatchObject([{ topic: "cats", text: "My cat needs a new bed." }]);
  const args = { text: "My cat needs a new bed.", topic: "cats" };
  expect(called).toEqual([{ name: "record", args, ok: true, by: "stand-in" }]);
  expect(fellBack()).toBe(0);
  expect(brain.label).toBe("Base: stand-in in Ollama, calling functions");
  expect(ollama.asked.length).toBe(1); // one round that worked is the whole job
  expect(ollama.asked[0]?.tools?.map((tool) => tool.function.name)).toEqual(BASE);
});

test("what you hear is what the functions answered, not the model's own words", async () => {
  const boasts = (asked: Asked) => ({
    ...filing(asked),
    content: "All saved under cats, dogs and birds!",
  });
  const { brain } = base(boasts);
  expect(await brain.reply("My cat needs a new bed.")).toBe("Filed under cats.");
  expect(await brain.reply("What do I have?")).toBe("1 topic: cats with 1.");
  expect(brain.context.map((message) => message.content)).toEqual([
    "My cat needs a new bed.",
    "Filed under cats.",
    "What do I have?",
    "1 topic: cats with 1.",
  ]);
});

test("two things in one breath are a call each, and each place is said once", async () => {
  const calls: [string, object][] = [
    ["record", { text: "Feed the cat", topic: "cats" }],
    ["record", { text: "Brush the cat", topic: "cats" }],
    ["record", { text: "Buy seeds", topic: "garden" }],
  ];
  const { brain } = base(() => ({ calls }));
  expect(await brain.reply("Feed and brush the cat, and buy seeds.")).toBe(
    "Filed under cats. Filed under garden.",
  );
  expect(readKept().length).toBe(3);
});

test("a model that says it filed something, but called nothing, is asked once more", async () => {
  const claims = (asked: Asked) => {
    const messages = asked.messages.slice(0, -1);
    return /called no function/.test(asked.messages.at(-1)?.content ?? "")
      ? filing({ ...asked, messages })
      : { content: "That is filed under garden." };
  };
  const { brain, ollama, fellBack } = base(claims);
  expect(await brain.reply("Buy seeds.")).toBe("Filed under inbox.");
  expect(readKept()).toMatchObject([{ topic: "inbox", text: "Buy seeds." }]);
  expect(ollama.asked.length).toBe(2);
  expect(fellBack()).toBe(0);
});

test("when it still calls nothing, Claude takes that one thing, and the local model the next", async () => {
  const deafToSeeds = (asked: Asked) =>
    /seeds/.test(asked.messages.findLast((message) => message.role === "user")?.content ?? "") ||
    /called no function/.test(asked.messages.at(-1)?.content ?? "")
      ? { content: "That is filed under garden." }
      : filing(asked);
  const { brain, seen, fellBack } = base(deafToSeeds);
  expect(await brain.reply("Buy seeds.")).toBe("The other one heard: Buy seeds.");
  expect(seen).toContain("The local model called nothing that worked");
  expect(readKept()).toEqual([]);
  expect(await brain.reply("My cat needs a new bed.")).toBe("Filed under cats.");
  expect(fellBack()).toBe(1);
  expect(brain.label).toBe("Base: stand-in in Ollama, calling functions");
});

test("the next thing said goes with the calls made before, and with no claim in words", async () => {
  const { brain, ollama } = base();
  await brain.reply("My cat needs a new bed.");
  await brain.reply("Buy seeds.");
  const second = ollama.asked.at(-1)?.messages;
  expect(second?.map((message) => message.role)).toEqual([
    "system",
    "user",
    "assistant",
    "tool",
    "user",
  ]);
  expect(second?.[3]).toEqual({ role: "tool", tool_name: "record", content: "Filed under cats." });
});

test("a look before the filing is no answer: it may still file", async () => {
  const looksFirst = (asked: Asked) =>
    afterCalls(asked) ? filing({ ...asked, messages: asked.messages.slice(0, 2) }) : topicsCall;
  const { brain, ollama } = base(looksFirst);
  expect(await brain.reply("My cat needs a new bed.")).toBe("Filed under cats.");
  expect(ollama.asked.length).toBe(2);
});

test("a question is answered by its first look, however far the model goes on looking", async () => {
  const { brain: filer } = base();
  await filer.reply("My cat needs a new bed.");
  const wanders = (asked: Asked) => ({
    calls: [["read_topic", { topic: afterCalls(asked) ? "dogs" : "cats" }] as [string, object]],
  });
  const { brain, ollama } = base(wanders);
  expect(await brain.reply("Read me what is under cats.")).toBe(
    "Under cats there is 1.\n1: My cat needs a new bed.",
  );
  expect(ollama.asked.length).toBe(2);
});

test("a model that can't call functions hands over to Claude, for the rest of the chat", async () => {
  const { brain, ollama, seen, fellBack } = base(() => ({
    error: "stand-in does not support tools",
  }));
  expect(await brain.reply("Buy seeds.")).toBe(
    "The local model did not manage, so Claude is filing from now on. The other one heard: Buy seeds.",
  );
  expect(seen).toContain("The local model did not manage");
  expect(await brain.reply("And soil.")).toBe("The other one heard: And soil.");
  expect(fellBack()).toBe(1);
  expect(ollama.asked.length).toBe(1); // the local model is not asked again
  expect(brain.label).toBe("Base: the other one");
});

test("a call written out as words is no call, so Claude takes over", async () => {
  const written = '{"name": "record", "arguments": {"text": "Buy seeds", "topic": "garden"}}';
  const { brain, fellBack } = base(() => ({ content: written }));
  expect(await brain.reply("Buy seeds.")).toMatch(
    /from now on\. The other one heard: Buy seeds\.$/,
  );
  expect(fellBack()).toBe(1);
  expect(readKept()).toEqual([]);
});

test("a call that Claude writes out as words is not read out", async () => {
  const written =
    '<invoke name="record">\n<parameter name="text">Buy seeds.</parameter>\n</invoke>';
  const noTools = () => ({ error: "stand-in does not support tools" });
  const { brain } = base(noTools, undefined, () => written);
  expect(await brain.reply("Buy seeds.")).toBe(
    "The local model did not manage, so Claude is filing from now on. Nothing was filed for that.",
  );
  expect(await brain.reply("And soil.")).toBe("Nothing was filed for that.");
});

test("a model that gives no answer in time hands over too", async () => {
  const slow = async () => {
    await Bun.sleep(400);
    return {};
  };
  const { brain, fellBack } = base(slow, 100);
  expect(await brain.reply("Buy seeds.")).toMatch(
    /from now on\. The other one heard: Buy seeds\.$/,
  );
  expect(fellBack()).toBe(1);
});

test("a function it has no right to is refused, and it is told so", async () => {
  const reaches = (asked: Asked) =>
    afterCalls(asked)
      ? { content: "I could not look that up." }
      : { calls: [["search_log", { words: "cow" }] as [string, object]] };
  const { brain, ollama, called } = base(reaches);
  expect(await brain.reply("What did I say about cows?")).toBe(
    "The other one heard: What did I say about cows?",
  );
  expect(called).toMatchObject([{ name: "search_log", ok: false }]);
  expect(ollama.asked[1]?.messages.at(-1)?.content).toBe("There is no function named search_log.");
});

test("the Claude model that stands by files through the door, and says only what the function answered", async () => {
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
  const args = { text: "My cat needs a new bed.", topic: "cats" };
  expect(called).toEqual([{ name: "record", args, ok: true, by: CLAUDE }]);
  expect(brain.label).toBe(`Base: ${CLAUDE}`);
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
