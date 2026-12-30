// Every ability has a whole entry in .capabilities: its parts are there, the files it names exist, and it is listed.
import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const read = (name: string) => readFileSync(join(root, ".capabilities", name), "utf8");
const entries = readdirSync(join(root, ".capabilities")).filter((name) => name !== "README.md");

test.each(entries)("%s is whole and listed", (name) => {
  const text = read(name);
  for (const part of ["## Purpose", "## Behavior", "## Example", "## Where it lives"])
    expect(text).toContain(part);
  const where = text.split("## Where it lives")[1] ?? "";
  const files = [...where.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? "");
  expect(files.length).toBeGreaterThan(0);
  expect(files.filter((file) => !existsSync(join(root, file)))).toEqual([]);
  expect(read("README.md")).toContain(`](${name})`);
});
