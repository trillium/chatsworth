import { expect, test } from "bun:test";
import { makeRules } from "../click-rules.ts";

const sounds = { start: ["cluck", "cluck_loud"], stop: ["tongue-click"], repeat: ["lip-pop"] };

test("a pair starts, one stops, and one more submits", () => {
  const rules = makeRules(sounds);
  expect(rules.hear("cluck", 1)).toBe("previous");
  expect(rules.hear("cluck_loud", 1.4)).toBe("start");
  expect(rules.state()).toBe("dictating");
  expect(rules.hear("tongue-click", 5)).toBe("stop");
  expect(rules.state()).toBe("review");
  expect(rules.hear("tongue-click", 7)).toBe("submit");
  expect(rules.state()).toBe("idle");
});

test("two that are too far apart are no pair", () => {
  const rules = makeRules(sounds);
  expect(rules.hear("cluck", 1)).toBe("previous");
  expect(rules.hear("cluck", 2)).toBe("previous");
  expect(rules.hear("cluck", 2.3)).toBe("start");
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
  expect(rules.hear("cluck", 2)).toBe("previous");
  expect(rules.hear("lip-pop", 3)).toBe("repeat");
  expect(rules.hear("clap", 4)).toBeUndefined();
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

test("hands-free, the sounds only move between parts, and two are never a start", () => {
  const rules = makeRules(sounds, "idle", false);
  expect(rules.hear("cluck", 1)).toBe("previous");
  expect(rules.hear("cluck", 1.6)).toBe("previous");
  expect(rules.hear("tongue-click", 3)).toBe("next");
  expect(rules.hear("lip-pop", 4)).toBe("repeat");
  expect(rules.state()).toBe("idle");
});
