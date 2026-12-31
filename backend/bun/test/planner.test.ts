import { beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { config } from "../config.ts";
import { logLine } from "../log.ts";
import { plannerStart } from "../planner.ts";

config.log = join(mkdtempSync(join(tmpdir(), "chatsworth-")), "log.jsonl");
beforeEach(() => rmSync(config.log, { force: true }));

const talk = (u: number, text: string, answer: string) => {
  logLine({ call: "a", u, who: "you", text, kind: "talk" });
  logLine({ call: "a", u, who: "voice", text: answer });
};

test("a new planner starts with nothing of what was said", () => {
  talk(1, "What does a cow eat?", "Mostly grass.");
  const { context, say } = plannerStart("new");
  expect(context).not.toMatch(/cow/);
  expect(context).toMatch(/running log/);
  expect(say).toBe("The planner is listening, with an empty chat.");
});

test("context hands it the last turns, as many as were asked for", () => {
  for (const n of [1, 2, 3]) talk(n, `question ${n}`, `answer ${n}`);
  const two = plannerStart("context", { number: 2 });
  expect(two.say).toBe("The planner is listening, and has the last 2 turns.");
  expect(two.context).toMatch(/question 2\n.*answer 2\n\n.*question 3\n.*answer 3$/);
  expect(two.context).not.toMatch(/question 1/);
  expect(plannerStart("context", { number: 1 }).say).toMatch(/the last 1 turn\.$/);
  expect(plannerStart("context").context).toMatch(/question 1/); // the settings' number, with none said
});

test("search hands it the places that mention the words", () => {
  talk(1, "What does a cow eat?", "Mostly grass.");
  talk(2, "How do I plan a garden?", "Start with the sun.");
  const { context, say } = plannerStart("search", { words: "cows" });
  expect(say).toBe("The planner is listening, and has 1 place in the log that mentions cows.");
  expect(context).toMatch(/What does a cow eat\?\nThe answer was: Mostly grass\./);
  expect(context).not.toMatch(/garden/);
});

test("with nothing to hand over, it says so and starts empty", () => {
  expect(plannerStart("context", { number: 5 }).say).toBe(
    "The log is empty, so the planner starts with an empty chat.",
  );
  expect(plannerStart("search", { words: "cow" }).say).toBe(
    "Nothing in the log mentions cow. The planner starts with an empty chat.",
  );
});
