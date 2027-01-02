// Which models a brain is connected to, and how full the context of each is, with stand-ins for the models.
import { afterAll, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeBrain } from "../brain.ts";
import { config } from "../config.ts";
import { PLANNER } from "../functions.ts";
import { update } from "../picks.ts";
import { standInOllama } from "./stand-ins/ollama.ts";

const folder = mkdtempSync(join(tmpdir(), "chatsworth-"));
config.picks = join(folder, "picks.json");
config.records = join(folder, "records.jsonl");
config.log = join(folder, "log.jsonl");
config.claude.command = join(folder, "claude");
const standIn = join(import.meta.dir, "stand-ins", "claude.ts");
writeFileSync(config.claude.command, `#!/bin/sh\nexec "${process.execPath}" "${standIn}" "$@"\n`);
chmodSync(config.claude.command, 0o755);
let files = true;
const ollama = standInOllama(() => (files ? { calls: [["topics", {}]] } : { error: "no tools" }));
config.ollama.url = config.base.url = config.tiny.url = ollama.url;
update({ hosted: true });
afterAll(() => {
  ollama.stop();
  rmSync(folder, { recursive: true, force: true });
});

test("Claude's context is what it last read and wrote, of the room its model has", async () => {
  const brain = makeBrain({ brain: "claude", model: "haiku", instructions: "" });
  expect(brain.connected()).toEqual([{ brain: "claude", model: "haiku", front: true }]);
  await brain.reply("Hello");
  expect(brain.connected()).toMatchObject([{ used: 39, room: 200_000 }]);
  brain.close();
});

test("a turn that calls functions does not count its context twice", async () => {
  const brain = makeBrain({
    brain: "claude",
    model: "opus",
    instructions: "",
    functions: PLANNER,
  });
  await brain.reply("Look in the log for a cow.");
  expect(brain.connected()).toMatchObject([{ used: 59, room: 200_000 }]); // and not 98
  brain.close();
});

test("a local model's room is the context it was given", async () => {
  files = false;
  const answers = standInOllama(() => ({ content: "Hi." }));
  config.ollama.url = config.tiny.url = answers.url;
  const local = makeBrain({ brain: "local", instructions: "" });
  await local.reply("Hello");
  expect(local.connected()).toMatchObject([{ brain: "local", used: 48, room: 8192 }]);
  const tiny = makeBrain({ brain: "tiny", instructions: "" });
  await tiny.reply("Hello");
  expect(tiny.connected()).toMatchObject([{ brain: "tiny", used: 48, room: 4096 }]);
  for (const one of [local, tiny, answers]) "stop" in one ? one.stop() : one.close();
});

test("the base level is connected to its stand-in too, once that is asked", async () => {
  files = true;
  const brain = makeBrain({ brain: "base", instructions: "" });
  await brain.reply("What do I have?");
  expect(brain.connected()).toMatchObject([{ brain: "local", front: true, used: 48, room: 8192 }]);
  files = false;
  await brain.reply("Buy milk.");
  expect(brain.connected()).toMatchObject([
    { brain: "local", front: false },
    { brain: "claude", front: true, room: 200_000 },
  ]);
  brain.close();
});

test("echo and the first mate have no model here", () => {
  for (const brain of ["echo", "mate"] as const)
    expect(makeBrain({ brain, instructions: "" }).connected()).toEqual([]);
});
