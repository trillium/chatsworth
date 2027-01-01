import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { changed, INSTRUCTIONS, picksFrom } from "../picks.ts";

const usual = {
  models: {},
  hosted: false,
  listen: "open",
  boost: 1,
  voices: { talk: "F1", rule: "M1" },
  instructions: INSTRUCTIONS,
} as const;

test("picks that make no sense become the usual ones", () => {
  expect(picksFrom({})).toEqual(usual);
  const bad = {
    brain: "gpt",
    models: { claude: 3 },
    listen: 3,
    boost: 9,
    voices: { talk: "../x" },
  };
  expect(picksFrom(bad)).toEqual(usual);
});

test("picks that do are kept", () => {
  const mine = {
    brain: "claude",
    models: { claude: "haiku" },
    hosted: true,
    listen: "clicks",
    boost: 4,
    voices: { talk: "M2", rule: "F5" },
    instructions: "",
  } as const;
  expect(picksFrom(mine)).toEqual(mine);
});

test("each thing that can answer can be picked", () => {
  for (const brain of ["claude", "base", "local", "tiny", "mate", "echo", "strict"] as const)
    expect(picksFrom({ brain }).brain).toBe(brain);
});

test("a change leaves the rest as it was, and each brain keeps its own model", () => {
  const before = picksFrom({ brain: "claude", models: { claude: "haiku" }, boost: 2 });
  const after = changed(before, { brain: "local", models: { local: "qwen3-coder:30b" } });
  expect(after).toMatchObject({ brain: "local", boost: 2 });
  expect(after.models).toEqual({ claude: "haiku", local: "qwen3-coder:30b" });
});

test("the page shows the same instructions before the server has answered", () => {
  const page = readFileSync(join(import.meta.dir, "../../../frontend/web/index.html"), "utf8");
  expect(page).toContain(`>${INSTRUCTIONS}</textarea>`);
});
