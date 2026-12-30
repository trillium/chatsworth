// A frontend and a backend share only contract/, so that any pair of them can run together.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const root = join(import.meta.dir, "..");
const files = [...new Bun.Glob("{frontend,backend,contract}/**/*.ts").scanSync(root)];
const home = (path: string) =>
  path.startsWith("contract/") ? "contract" : path.split("/").slice(0, 2).join("/");

test.each(files)("%s imports only its own folder and the contract", (file) => {
  const code = readFileSync(join(root, file), "utf8");
  const outside = [...code.matchAll(/(?:from|import\()\s*"(\.\.?\/[^"]+)"/g)]
    .map((m) => relative(root, join(root, dirname(file), m[1] ?? "")))
    .filter((path) => home(path) !== "contract" && home(path) !== home(file));
  expect(outside).toEqual([]);
});
