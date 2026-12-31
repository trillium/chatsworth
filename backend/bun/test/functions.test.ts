import { beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { config } from "../config.ts";
import { BASE, callFn, FUNCTIONS, named, PLANNER, schemaOf } from "../functions.ts";
import { logLine } from "../log.ts";
import { readKept, under } from "../records.ts";

const folder = mkdtempSync(join(tmpdir(), "chatsworth-"));
config.records = join(folder, "records.jsonl");
config.log = join(folder, "log.jsonl");
beforeEach(() => {
  rmSync(config.records, { force: true });
  rmSync(config.log, { force: true });
});

test("record files a thing under its topic, in the words that were said", () => {
  const args = { text: " Water the tomatoes on Friday ", topic: "Garden.", kind: "task" };
  expect(callFn("record", args)).toEqual({ ok: true, text: "Filed under garden." });
  expect(readKept()).toMatchObject([
    { topic: "garden", kind: "task", text: "Water the tomatoes on Friday" },
  ]);
});

test("a kind that is not one of the three is a note, and no topic is the inbox", () => {
  callFn("record", { text: "a", topic: "garden", kind: "reminder" });
  expect(readKept()[0]?.kind).toBe("note");
  expect(callFn("record", { text: "a", topic: "?!" }).text).toBe("Filed under inbox.");
});

test("a topic said in the plural or the singular is the one that was there first", () => {
  callFn("record", { text: "a", topic: "pets" });
  expect(callFn("record", { text: "b", topic: "Pet" }).text).toBe("Filed under pets.");
  callFn("record", { text: "c", topic: "car" });
  expect(callFn("record", { text: "d", topic: "cars" }).text).toBe("Filed under car.");
  expect(callFn("record", { text: "e", topic: "carpet" }).text).toBe("Filed under carpet.");
});

test("arguments that do not fit come back as words, and nothing is filed", () => {
  expect(callFn("record", { topic: "garden" })).toMatchObject({ ok: false });
  expect(callFn("record", { text: "  ", topic: "garden" }).text).toMatch(/^record needs text/);
  expect(callFn("read_log", { turns: "many" }).text).toBe("read_log needs turns as a number.");
  expect(callFn("erase_everything", {})).toEqual({
    ok: false,
    text: "There is no function named erase_everything.",
  });
  expect(readKept()).toEqual([]);
});

test("a level can call only the functions it was given", () => {
  expect(callFn("record", { text: "a", topic: "b" }, PLANNER).ok).toBe(false);
  expect(callFn("search_log", { words: "cow" }, BASE).ok).toBe(false);
  expect(readKept()).toEqual([]);
  expect(named(PLANNER).map((fn) => fn.name)).not.toContain("record");
});

test("topics are listed with their counts, the fullest first", () => {
  expect(callFn("topics", {}).text).toBe("Nothing is filed yet.");
  for (const topic of ["cats", "garden", "garden"]) callFn("record", { text: "a", topic });
  expect(callFn("topics", {}).text).toBe("2 topics: garden with 2, cats with 1.");
});

test("a topic is read back a line an item, also by a name that is nearly its own", () => {
  callFn("record", { text: "Water the tomatoes", topic: "garden" });
  callFn("record", { text: "Buy seeds.", topic: "garden" });
  expect(callFn("read_topic", { topic: "Gardens" }).text).toBe(
    "Under garden there are 2.\n1: Water the tomatoes.\n2: Buy seeds.",
  );
  expect(under("cats")).toBeUndefined();
  expect(callFn("read_topic", { topic: "cats" }).text).toBe(
    "Nothing is filed under cats. The topics are garden with 2.",
  );
});

test("the log is searched and read back in words", () => {
  expect(callFn("search_log", { words: "cow" }).text).toBe("Nothing in the log mentions cow.");
  expect(callFn("read_log", { turns: 3 }).text).toBe("The log is empty.");
  logLine({ call: "a", u: 1, who: "you", text: "What does a cow eat", kind: "talk" });
  logLine({ call: "a", u: 1, who: "voice", text: "Mostly grass." });
  expect(callFn("search_log", { words: "cows" }).text).toMatch(
    /^1 place in the log mentions cows\.\n1: On \w+ \d+, you said: What does a cow eat\. The answer was: Mostly grass\.$/,
  );
  expect(callFn("read_log", { turns: "1" }).text).toMatch(/the person said: What does a cow eat/);
});

test("a model is told each function's arguments, and which it has to give", () => {
  const record = FUNCTIONS.find((fn) => fn.name === "record");
  expect(record && schemaOf(record)).toMatchObject({
    type: "object",
    required: ["text", "topic"],
    properties: { kind: { type: "string", enum: ["note", "task", "idea"] } },
  });
});
