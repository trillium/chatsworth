import { expect, test } from "bun:test";
import { makeRules } from "../src/server/click-rules.ts";

const sounds = { start: ["cluck", "cluck_loud"], stop: ["tongue-click"], back: ["lip-pop"] };

test("a pair starts, one stops, and one more submits", () => {
  const rules = makeRules(sounds);
  expect(rules.hear("cluck", 1)).toBeUndefined();
  expect(rules.hear("cluck_loud", 1.8)).toBe("start");
  expect(rules.state()).toBe("dictating");
  expect(rules.hear("tongue-click", 5)).toBe("stop");
  expect(rules.state()).toBe("review");
  expect(rules.hear("tongue-click", 7)).toBe("submit");
  expect(rules.state()).toBe("idle");
});

test("two that are too far apart are no pair", () => {
  const rules = makeRules(sounds);
  rules.hear("cluck", 1);
  expect(rules.hear("cluck", 3)).toBeUndefined();
  expect(rules.hear("cluck", 4)).toBe("start");
});

test("one sound can't count twice", () => {
  const rules = makeRules(sounds);
  rules.press("start");
  expect(rules.hear("tongue-click", 2)).toBe("stop");
  expect(rules.hear("tongue-click", 2.2)).toBeUndefined();
  expect(rules.state()).toBe("review");
});

test("with no draft, sounds move between the parts of a reply", () => {
  const rules = makeRules(sounds);
  expect(rules.hear("tongue-click", 1)).toBe("next");
  expect(rules.hear("lip-pop", 2)).toBe("previous");
  expect(rules.hear("clap", 3)).toBeUndefined();
});

test("a button acts only where it fits", () => {
  const rules = makeRules(sounds);
  expect(rules.press("submit")).toBeUndefined();
  expect(rules.press("start")).toBe("start");
  expect(rules.press("stop")).toBe("stop");
  expect(rules.press("start")).toBe("start");
  rules.reset();
  expect(rules.state()).toBe("idle");
});
