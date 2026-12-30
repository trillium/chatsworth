import { expect, test } from "bun:test";
import { type FoundFunction, instrument } from "../src/codemap/instrument.ts";

const CODE = `
const twice = (n: number) => n * 2;
function sum(list: number[]) {
  let all = 0;
  list.forEach((n) => { all += n; });
  return all;
}
class Shelf {
  private books: string[] = [];
  constructor(first: string) { this.add(first); }
  add(book: string) { this.books.push(book); return this; }
  get size() { return this.books.length; }
}
const wrapped = ((n: number) => ({ n })) as (n: number) => { n: number };
async function risky() {
  try { throw new Error("one"); } catch { twice(1); }
  await Promise.reject(new Error("two")).catch(() => {});
}
sum([1, 2, 3].map((n) => twice(n)));
const shelf = new Shelf("a").add("b").add("c");
wrapped(shelf.size);
await risky();
`;

const AsyncFunction = (async () => {}).constructor as FunctionConstructor;
async function run() {
  const found: FoundFunction[] = [];
  const count: number[] = [];
  const caught: string[] = [];
  const places: number[] = [];
  const code = instrument(CODE, {
    add: (f) => {
      count.push(0);
      return found.push(f) - 1;
    },
    addCatch: ({ line }) => places.push(line) - 1,
  });
  const say = (id: number, error: unknown) =>
    caught.push(`${places[id]}: ${error instanceof Error ? error.message : error}`);
  const globals = {
    __cm: (id: number) => {
      count[id]++;
    },
    __cmCatch: say,
    __cmCaught: (id: number, then: (error: unknown) => unknown) => (error: unknown) => {
      say(id, error);
      return then(error);
    },
  };
  const js = new Bun.Transpiler({ loader: "ts" }).transformSync(code);
  await new AsyncFunction(...Object.keys(globals), js)(...Object.values(globals));
  return {
    code,
    found,
    caught,
    ran: Object.fromEntries(found.map((f, id) => [f.name, count[id]])),
  };
}

test("counts every function each time it runs", async () => {
  expect((await run()).ran).toEqual({
    twice: 4,
    sum: 1,
    "list.forEach()": 3,
    "Shelf.constructor": 1,
    "Shelf.add": 3,
    "Shelf.size": 1,
    wrapped: 1,
    risky: 1,
    "catch()": 1,
    "map()": 3,
  });
});

test("knows where each function is, and what it sits in", async () => {
  const { found } = await run();
  expect(found.find((f) => f.name === "sum")).toMatchObject({ line: 3, end: 7 });
  expect(found.find((f) => f.name === "list.forEach()")).toMatchObject({ line: 5, inside: "sum" });
});

test("reports what each catch was given, and keeps every line in its place", async () => {
  const { code, caught } = await run();
  expect(caught).toEqual(["16: one", "17: two"]);
  expect(code.split("\n").length).toBe(CODE.split("\n").length);
});

test("swaps an import for its stand-in", () => {
  const none = { add: () => 0, addCatch: () => 0 };
  const code = 'import { a } from "node:fs";\nimport { b } from "./b.js";\n';
  expect(instrument(code, { ...none, standIns: { "node:fs": "/here/fs.ts" } })).toBe(
    'import { a } from "/here/fs.ts";\nimport { b } from "./b.js";\n',
  );
});
