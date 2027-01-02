import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { erase } from "../codemap/erase.ts";

const root = decodeURIComponent(new URL("../../../", import.meta.url).pathname);
const files = [...new Bun.Glob("{contract,frontend,backend}/**/*.ts").scanSync(root)].filter(
  (file) => !file.includes("/test/"),
);
const typed = new Bun.Transpiler({ loader: "ts" });
const plain = new Bun.Transpiler({ loader: "js" });

test.each(files)("%s comes out as Bun would write it", (file) => {
  const source = readFileSync(root + file, "utf8");
  const code = erase(source);
  expect(plain.transformSync(code)).toBe(typed.transformSync(source));
  expect(code.length).toBe(source.length);
  expect(code.split("\n").length).toBe(source.split("\n").length);
});
