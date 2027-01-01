// The hosted switch: with it off no level, fallback or planner starts a hosted model, and switching off in a call
// ends the hosted chat at once. The hosted program is a stand-in that records every start.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeBase } from "../base.ts";
import { makeBrain } from "../brain.ts";
import { config } from "../config.ts";
import { PLANNER } from "../functions.ts";
import { HOSTED_OFF, HostedOff, hostedOn, largest, startHosted } from "../hosted.ts";
import { logLine } from "../log.ts";
import { picks, update } from "../picks.ts";
import { CAN_LOOK } from "../planner.ts";
import { readKept } from "../records.ts";
import { type Asked, filing, standInOllama } from "./stand-ins/ollama.ts";

const folder = mkdtempSync(join(tmpdir(), "chatsworth-"));
config.picks = join(folder, "picks.json");
config.records = join(folder, "records.jsonl");
config.log = join(folder, "log.jsonl");
const starts = join(folder, "starts");
config.claude.command = join(folder, "claude");
const standIn = join(import.meta.dir, "stand-ins", "claude.ts");
writeFileSync(
  config.claude.command,
  `#!/bin/sh\necho $$ >> "${starts}"\nexec "${process.execPath}" "${standIn}" "$@"\n`,
);
chmodSync(config.claude.command, 0o755);

const STRONG = "the-strongest";
// The strongest model files and looks into the log; any other one answers in words only.
const local = standInOllama((asked: Asked) => {
  if (asked.model === "chatty")
    return asked.messages.some((m) => m.tool_name)
      ? { content: "We chose A.%#%#Also B." }
      : { content: "Let me look.", calls: [["search_log", { words: "cat" }]] };
  if (asked.model === "no-tools")
    return asked.tools
      ? { error: "registry.ollama.ai/library/no-tools does not support tools" }
      : { content: "Answered without functions." };
  if (asked.model !== STRONG) return { content: "A local model here." };
  if (asked.messages.some((m) => m.tool_name === "search_log"))
    return { content: "We decided on the cat." };
  if (asked.tools?.some((tool) => tool.function.name === "search_log"))
    return { calls: [["search_log", { words: "cat" }]] };
  return filing(asked);
});
config.ollama.url = local.url;
config.base.url = local.url;
config.smart.local = STRONG;
afterAll(() => {
  local.stop();
  rmSync(folder, { recursive: true, force: true });
});

const started = () => {
  try {
    return readFileSync(starts, "utf8").split("\n").filter(Boolean);
  } catch {
    return [];
  }
};
beforeEach(() => {
  rmSync(starts, { force: true });
  update({ hosted: false });
});
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("hosted models are off until you turn them on, and the switch is kept", () => {
  rmSync(config.picks, { force: true });
  expect(picks().hosted).toBe(false);
  update({ hosted: true });
  expect(picks().hosted).toBe(true);
  expect(JSON.parse(readFileSync(config.picks, "utf8")).hosted).toBe(true);
});

test("off: asking for Claude starts no hosted program", async () => {
  expect(() => makeBrain({ brain: "claude", model: "opus", instructions: "" })).toThrow(HOSTED_OFF);
  expect(started()).toEqual([]);
});

test("off: the planner is the strongest local model, which calls the log's functions itself", async () => {
  local.asked.length = 0;
  logLine({ call: "a", u: 1, who: "you", text: "My cat needs a bed.", kind: "talk" });
  const planner = makeBrain({
    brain: "local",
    model: STRONG,
    instructions: "",
    functions: PLANNER,
  });
  expect(await planner.reply("what did we decide about her?")).toBe("We decided on the cat.");
  planner.close();
  expect(new Set(local.asked.map((asked) => asked.model))).toEqual(new Set([STRONG]));
  expect(local.asked[0]?.tools?.map((tool) => tool.function.name).sort()).toEqual(
    [...PLANNER].sort(),
  );
  expect(started()).toEqual([]);
});

test("off: when the base model files nothing, a local model stands in, and no hosted program starts", async () => {
  local.asked.length = 0;
  rmSync(config.records, { force: true });
  const brain = makeBrain({ brain: "base", instructions: "" });
  expect(await brain.reply("My cat needs a new bed.")).toBe("Filed under cats.");
  brain.close();
  expect(local.asked.map((asked) => asked.model).at(-1)).toBe(STRONG);
  expect(readKept()).toMatchObject([{ topic: "cats", text: "My cat needs a new bed." }]);
  expect(started()).toEqual([]);
});

test("a local stand-in with nothing behind it reports a failure, and the next words try again", async () => {
  let failing = true;
  const flaky = standInOllama(() =>
    failing
      ? { error: "out of memory" }
      : filing({ model: "m", messages: [{ role: "user", content: "a cat" }] }),
  );
  const brain = makeBase({ url: flaky.url, model: "m", watch() {}, state() {} });
  await expect(brain.reply("a cat")).rejects.toThrow("out of memory");
  failing = false;
  expect(await brain.reply("a cat")).toBe("Filed under cats.");
  brain.close();
  flaky.stop();
});

test("a Claude chat that the switch ended is not used again after it is switched back on", async () => {
  update({ hosted: true });
  const brain = makeBrain({ brain: "base", instructions: "" });
  await brain.reply("remember nothing").catch(() => {}); // the base model files nothing, so Claude stands in
  expect(started()).toHaveLength(1);
  update({ hosted: false });
  update({ hosted: true });
  await brain.reply("again").catch(() => {});
  expect(started()).toHaveLength(2); // a new chat, not the killed one
  brain.close();
});

test("the gate itself refuses a start while off, with the words to say", () => {
  expect(() => startHosted([], { cwd: folder, env: process.env })).toThrow(HostedOff);
  expect(HOSTED_OFF).toBe("Hosted models are off. Say hosted on.");
});

test("on: Claude starts, and switching off ends that chat at once", async () => {
  update({ hosted: true });
  expect(hostedOn()).toBe(true);
  const brain = makeBrain({ brain: "claude", model: "haiku", instructions: "" });
  await brain.reply("hello");
  const [pid] = started().map(Number);
  expect(started()).toHaveLength(1);
  expect(alive(pid as number)).toBe(true);
  update({ hosted: false });
  const until = Date.now() + 3000;
  while (alive(pid as number) && Date.now() < until) await Bun.sleep(20);
  expect(alive(pid as number)).toBe(false);
  brain.close();
});

test("the strongest local model is the largest one Ollama holds", () => {
  expect(
    largest({
      models: [
        { name: "small", size: 1 },
        { name: "big", size: 30 },
        { name: "middle", size: 9 },
      ],
    }),
  ).toBe("big");
  expect(largest({})).toBeUndefined();
});

test("a planner whose model needs no function is asked once, so its words are written once", async () => {
  local.asked.length = 0;
  config.smart.local = "plain";
  const planner = makeBrain({
    brain: "local",
    model: "plain",
    instructions: "",
    functions: PLANNER,
  });
  expect(await planner.reply("hello there")).toBe("A local model here.");
  planner.close();
  config.smart.local = STRONG;
  expect(local.asked.filter((asked) => asked.model === "plain")).toHaveLength(1);
});

test("the largest model may not call functions: it answers again without them, and is not told it has them", async () => {
  local.asked.length = 0;
  config.smart.local = "no-tools";
  const planner = makeBrain({
    brain: "local",
    model: "no-tools",
    instructions: `Be brief.\n\n${CAN_LOOK}`,
    functions: PLANNER,
  });
  expect(await planner.reply("what did we decide?")).toBe("Answered without functions.");
  planner.close();
  config.smart.local = STRONG;
  const [refused, second] = local.asked.filter((asked) => asked.model === "no-tools");
  expect(refused?.tools).toBeDefined();
  expect(second?.tools).toBeUndefined();
  expect(second?.messages[0]?.content).toBe("Be brief.\n\n");
});

test("a kept local model that the settings no longer list is replaced by the first one, and the strongest is kept", () => {
  const gone = makeBrain({ brain: "local", model: "a-model-since-removed", instructions: "" });
  expect(gone.label).toContain(config.ollama.models[0] as string);
  gone.close();
  const strongest = makeBrain({ brain: "local", model: STRONG, instructions: "" });
  expect(strongest.label).toContain(STRONG);
  strongest.close();
});

test("words that the planner says before it calls a function are kept, and a part ends them", async () => {
  config.smart.local = "chatty";
  const planner = makeBrain({
    brain: "local",
    model: "chatty",
    instructions: "",
    functions: PLANNER,
  });
  const sent: string[] = [];
  const reply = await planner.reply("what did we decide?", (piece) => sent.push(piece));
  planner.close();
  config.smart.local = STRONG;
  expect(reply).toBe("Let me look.%#%#We chose A.%#%#Also B.");
  expect(sent.join("")).toBe(reply);
});
