// The hosted switch: captain's ask that with it off no level, fallback or planner starts a hosted model, and that
// switching off in a call ends the hosted chat at once. The hosted program is a stand-in that records every start.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeBrain } from "../brain.ts";
import { config } from "../config.ts";
import { PLANNER } from "../functions.ts";
import { HOSTED_OFF, HostedOff, hostedOn, largest, startHosted } from "../hosted.ts";
import { picks, update } from "../picks.ts";
import { standInOllama } from "./stand-ins/ollama.ts";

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

const local = standInOllama(() => ({ content: "A local model here." }));
config.ollama.url = local.url;
config.base.url = local.url;
config.smart.local = "the-strongest";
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

test("off: asking for Claude, its planner with functions, and the base level start no hosted program", async () => {
  const claude = makeBrain({ brain: "claude", model: "opus", instructions: "" });
  expect(await claude.reply("hello")).toBe("A local model here.");
  const planner = makeBrain({
    brain: "claude",
    model: "opus",
    instructions: "",
    functions: PLANNER,
  });
  expect(await planner.reply("what did we decide")).toBe("A local model here.");
  claude.close();
  planner.close();
  expect(started()).toEqual([]);
});

test("off: the base level's stand-in is a local model, so a local model that files nothing starts no hosted program", async () => {
  const brain = makeBrain({ brain: "base", instructions: "" });
  await brain.reply("remember to buy milk").catch(() => {}); // nothing is filed and nothing may stand in
  brain.close();
  expect(started()).toEqual([]);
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
