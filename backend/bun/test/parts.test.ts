import { expect, test } from "bun:test";
import { inParts } from "../parts.ts";

test("a reply with marks is split at them", () => {
  expect(inParts("One. %#%# Two. Still two. %#%#")).toEqual(["One.", "Two. Still two."]);
});

test("a reply without marks gets two sentences in each part", () => {
  expect(inParts("One. Two! Three? Four.\n\nFive")).toEqual(["One. Two!", "Three? Four.", "Five."]);
});

test("a long sentence is a part of its own", () => {
  const long = `${"word ".repeat(50)}end.`;
  expect(inParts(`${long} Short.`)).toEqual([long, "Short."]);
});

test("nothing to say gives no parts", () => {
  expect(inParts(" \n ")).toEqual([]);
});
