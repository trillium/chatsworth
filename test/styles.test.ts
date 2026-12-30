import { expect, test } from "bun:test";
import { makeStyle } from "../src/server/styles.ts";

test("Tailwind makes the classes the page uses, from its HTML and its code", async () => {
  const css = await makeStyle();
  expect(css).toContain(".aria-pressed\\:bg-hi-soft"); // index.html
  expect(css).toContain(".\\[\\&\\>li\\]\\:border-l-3"); // with a > inside
  expect(css).toContain(".animate-near"); // sounds.ts
  expect(css).toContain("--color-paper: light-dark("); // the page's own colors
});
