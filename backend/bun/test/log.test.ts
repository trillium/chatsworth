import { beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { config } from "../config.ts";
import { lastTurns, logLine, readLog, searchLog, turns, written } from "../log.ts";

const file = join(mkdtempSync(join(tmpdir(), "chatsworth-")), "deep", "log.jsonl");
config.log = file;
beforeEach(() => rmSync(file, { force: true }));

let u = 0;
const said = (text: string, kind: "talk" | "note" | "command" | "missed" = "talk", call = "a") =>
  logLine({ call, u: ++u, who: "you", text, kind });
const answered = (text: string, call = "a") => logLine({ call, u, who: "voice", text, by: "Echo" });

test("each thing said and each answer is one line, kept in order", () => {
  expect(readLog()).toEqual([]);
  said("What does a cow eat?");
  answered("Mostly grass.");
  expect(readLog()).toMatchObject([
    { who: "you", text: "What does a cow eat?", kind: "talk" },
    { who: "voice", text: "Mostly grass.", by: "Echo" },
  ]);
  expect(Date.parse(readLog()[0]?.at ?? "")).toBeGreaterThan(0);
});

test("a line that is not whole is passed over", () => {
  said("one");
  writeFileSync(file, '{"who":"you"\n', { flag: "a" });
  said("two");
  expect(readLog().map((line) => line.text)).toEqual(["one", "two"]);
});

test("a turn is something you said with its answer, and commands are no turns", () => {
  said("What does a cow eat?");
  answered("Mostly grass.");
  said("go next", "command");
  said("bananas", "missed");
  said("larger buttons", "note");
  expect(turns().map(({ you, answers }) => [you.text, answers.map((a) => a.text)])).toEqual([
    ["What does a cow eat?", ["Mostly grass."]],
    ["larger buttons", []],
  ]);
});

test("an answer that comes late still goes to the words it answers", () => {
  said("first question");
  const first = u;
  said("second question");
  logLine({ call: "a", u: first, who: "voice", text: "first answer" });
  expect(turns()[0]?.answers[0]?.text).toBe("first answer");
  expect(turns()[1]?.answers).toEqual([]);
});

test("the last turns reach back as far as asked, across calls", () => {
  for (const [i, call] of ["a", "a", "b", "b"].entries()) said(`thing ${i + 1}`, "talk", call);
  expect(lastTurns(2).map((turn) => turn.you.text)).toEqual(["thing 3", "thing 4"]);
  expect(lastTurns(0)).toEqual([]);
  expect(lastTurns(99).length).toBe(4);
});

test("a search finds a word written a little differently", () => {
  said("We should buy two cows for the farm.");
  said("How do I plan a garden?");
  said("Tell me about Moscow.");
  expect(searchLog("cow").map((hit) => hit.turn.you.text)).toEqual([
    "We should buy two cows for the farm.",
  ]);
  expect(searchLog("gardn planing").map((hit) => hit.turn.you.text)).toEqual([
    "How do I plan a garden?",
  ]);
  expect(searchLog("tractor")).toEqual([]);
});

test("two words written as one, or one as two, are found", () => {
  said("I went to highschool there.");
  said("The high school was small.");
  said("How high is that school fence?");
  expect(searchLog("high school").map((hit) => hit.score)).toEqual([1, 0.95, 0.9]);
  expect(searchLog("highschool").length).toBe(2);
});

test("a search also reads the answers, and leaves commands out", () => {
  said("What is a good pet?");
  answered("A cow, if you have the room.");
  said("agent search cow", "command");
  const [hit, ...more] = searchLog("cow");
  expect(more).toEqual([]);
  expect(hit?.line.who).toBe("voice");
  expect(hit?.turn.you.text).toBe("What is a good pet?");
});

test("the best match comes first, and of equal ones the newest", () => {
  said("cows are calm");
  said("a cow is calm");
  said("the cow sleeps");
  expect(searchLog("cow", 2).map((hit) => hit.turn.you.text)).toEqual([
    "the cow sleeps",
    "a cow is calm",
  ]);
});

test("turns are written out for a model with their day and their answers", () => {
  said("What does a cow eat?");
  answered("Mostly grass.");
  expect(written(turns())).toMatch(
    /^On \w+ \d+, the person said: What does a cow eat\?\nThe answer was: Mostly grass\.$/,
  );
});
