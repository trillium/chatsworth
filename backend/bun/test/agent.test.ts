import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AGENT, agentFor } from "../agent.ts";
import { commandFor } from "../commands.ts";

const found = (said: string) => {
  const { id, number, words } = agentFor(said) ?? {};
  return [id, number ?? words].filter((part) => part !== undefined);
};

test("the level changes by fixed words, however they are written down", () => {
  expect(found("Agent base.")).toEqual(["agent base"]);
  expect(found("agent commands")).toEqual(["agent strict"]);
  expect(found("Agent command.")).toEqual(["agent strict"]);
  expect(found("Agent Topic")).toEqual(["agent topics"]);
  expect(found("Agent, deterministic!")).toEqual(["agent strict"]);
  expect(found("Agent Smart New")).toEqual(["agent smart"]);
  expect(found("agent smart")).toEqual(["agent smart"]);
});

test("context takes a number, said as a word or not at all", () => {
  expect(found("Agent Smart Context")).toEqual(["agent smart context"]);
  expect(found("agent smart context five")).toEqual(["agent smart context", 5]);
  expect(found("agent smart context twenty five")).toEqual(["agent smart context", 25]);
  expect(found("agent smart context 12")).toEqual(["agent smart context", 12]);
});

test("a search keeps the words that follow, as they were said", () => {
  expect(found("Agent Smart search cow")).toEqual(["agent smart search", "cow"]);
  expect(found("agent smart search high school")).toEqual(["agent smart search", "high school"]);
  expect(found("agent search two cows")).toEqual(["agent search", "two cows"]);
  expect(found("agent note buy oat milk")).toEqual(["agent note", "buy oat milk"]);
  expect(found("agent read garden")).toEqual(["agent read", "garden"]);
  expect(found("agent smart search")).toEqual(["agent smart search", ""]);
});

test("a sentence that only holds these words is no command", () => {
  expect(found("my agent smart new idea")).toEqual([]);
  expect(found("tell the agent base to wait")).toEqual([]);
  expect(found("agent smart new please start now")).toEqual([]);
  expect(found("agent topics are fun")).toEqual([]);
});

test("none of them takes the place of one of the page's own commands", () => {
  for (const { say } of AGENT) for (const words of say) expect(commandFor(words)).toBeUndefined();
});

test("the page lists each with its number or words shown", () => {
  expect(AGENT.find((command) => command.id === "agent smart context")?.say).toEqual([
    "agent smart context",
    "agent smart context <number>",
  ]);
  expect(AGENT.find((command) => command.id === "agent smart search")?.say).toEqual([
    "agent smart search <words>",
  ]);
});

test("your own ways of saying one are rules too", () => {
  const file = join(mkdtempSync(join(tmpdir(), "chatsworth-")), "config.json");
  const alsoSay = { "agent smart search": ["planner find <words>"], "agent base": ["just file"] };
  writeFileSync(file, JSON.stringify({ alsoSay }));
  const ask = `import { agentFor } from "./backend/bun/agent.ts";
    const found = (said) => { const f = agentFor(said); return f ? f.id + ":" + (f.words ?? "") : "none"; };
    console.log(["planner find cow", "just file", "agent base", "planner find"].map(found).join());`;
  const run = Bun.spawnSync([process.execPath, "-e", ask], {
    cwd: join(import.meta.dir, "../../.."),
    env: { ...process.env, CHATSWORTH_CONFIG: file },
  });
  expect(run.stdout.toString().trim()).toBe(
    "agent smart search:cow,agent base:,agent base:,agent smart search:",
  );
});
