import { expect, test } from "bun:test";
import { details, use } from "../src/server/tools.ts";

const print = (text: string) => [process.execPath, "-e", `console.log(${JSON.stringify(text)})`];
const tool = { say: ["what's open"], does: "Reads it.", command: print("**Lamp** is on\n") };

test("a program's own words are read out, without the markup", async () => {
  expect(await use(tool)).toEqual({ parts: ["Lamp is on"] });
  expect(await use({ ...tool, done: "The lamp is on." })).toEqual({ parts: ["The lamp is on."] });
});

test("a list is read an item at a time", async () => {
  const items = [{ title: "Water the plants" }, { title: "Read https://example.com" }];
  const list = { ...tool, reads: "list" as const, start: "things are open" };
  const found = await use({ ...list, command: print(JSON.stringify(items)) });
  expect(found.parts).toEqual(["2 things are open. 1: Water the plants.", "2: Read a link."]);
  expect(found.items).toEqual(items);
  const none = await use({ ...list, command: print("[]"), none: "All done." });
  expect(none.parts).toEqual(["All done."]);
});

test("a program that fails says why", async () => {
  const command = [process.execPath, "-e", "console.error('no such lamp'); process.exit(2)"];
  await expect(use({ ...tool, command })).rejects.toThrow("no such lamp");
});

test("a long text comes in parts of a few sentences", () => {
  const description = "One sentence of some length here. ".repeat(20);
  const parts = details({ title: "a", description });
  expect(parts.length).toBeGreaterThan(1);
  for (const part of parts) expect(part.length).toBeLessThan(300);
  expect(details({ title: "a" })).toEqual(["It has no text besides its title."]);
});
