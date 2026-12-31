// A frontend can use the scripts of another one, so what they need has to be there: the files, the elements, the brains.
import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pagesOf } from "../backend/bun/served.ts";

const root = join(import.meta.dir, "..", "frontend");
const read = (...path: string[]) => readFileSync(join(root, ...path), "utf8");
const frontends = readdirSync(root).map((name) => {
  const files: string[] = JSON.parse(read(name, "served.json"));
  return { name, files, html: read(name, "index.html") };
});

test.each(frontends)("$name lists files that exist", ({ name, files }) => {
  expect(files.filter((file) => !existsSync(join(root, name, file)))).toEqual([]);
});

// As contract/README.md says: files of another frontend find each other as before.
test.each(frontends)("$name serves every script that another one imports", ({ name }) => {
  const pages = pagesOf(join(root, name));
  const missing = [...pages].flatMap(([path, file]) =>
    path.endsWith(".ts")
      ? [...read(name, file).matchAll(/^import (type )?[^;]*?from "(\.[^"]+)"/gm)]
          .filter(([, type]) => !type)
          .map((m) => new URL(m[2], `http://page${path}`).pathname)
          .filter((wanted) => !pages.has(wanted))
      : [],
  );
  expect(missing).toEqual([]);
});

// "The page's own HTML holds every one that is asked for", as dom.ts says.
test.each(frontends)(
  "$name holds every element that its scripts ask for",
  ({ name, files, html }) => {
    const scripts = files.filter((file) => /^(\.\.\/\w+\/)?\w+\.ts$/.test(file));
    const asked = scripts.flatMap((file) =>
      [...read(name, file).matchAll(/(?:\$|\bat)(?:<\w+>)?\("([\w-]+)"\)/g)].map((m) => m[1]),
    );
    expect(asked.length).toBeGreaterThan(50);
    expect([...new Set(asked)].filter((id) => !html.includes(`id="${id}"`))).toEqual([]);
  },
);

test.each(frontends)("$name offers the same brains and instructions as web", ({ html }) => {
  const parts = (page: string) => [
    page.match(/<select id="brain">.*?<\/select>/s)?.[0].match(/value="\w+"/g),
    page.match(/<textarea id="instructions".*?<\/textarea>/s)?.[0],
  ];
  expect(parts(html)).toEqual(parts(read("web", "index.html")));
});
