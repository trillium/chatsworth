import { expect, test } from "bun:test";
import { almostCommand, closest } from "../closest.ts";

test("a word heard wrong still points at its command", () => {
  expect(closest("Go text.").say).toBe("go next");
  expect(closest("go next").score).toBe(1);
  expect(closest("could you go next then").say).toBe("go next");
});

test("an agent command heard wrong points at it too", () => {
  expect(closest("agent bass").say).toBe("agent base");
  expect(almostCommand("agent smart knew")).toBe(true);
});

test("only short words that are nearly a command count as almost one", () => {
  expect(almostCommand("go text")).toBe(true);
  expect(almostCommand("What is a good name for a small gray cat?")).toBe(false);
  expect(almostCommand("Paris")).toBe(false);
});
