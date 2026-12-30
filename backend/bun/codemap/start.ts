// Switches the code map on. Loaded ahead of the server with: bun --preload ./backend/bun/codemap/start.ts backend/bun/main.ts
// Leave that out and the page runs exactly as before, with no map. Every signal comes from code that really ran:
//   loaded    Bun asked for the file's code, and got it from here
//   ran       a counting call at the start of every function, added as the file is loaded (instrument.ts)
//   read      the file and program functions that the page imports are stand-ins that take note (stand-ins)
//   trouble   every catch and .catch reports the error it was given; Bun reports one that nobody caught

import { readFileSync } from "node:fs";
import { plugin } from "bun";
import { addCatch, addFn, dirty, files, HERE, inFolder, short } from "./core.ts";
import { instrument } from "./instrument.ts";
import { watchFetch } from "./programs.ts";
import * as serve from "./serve.ts";

declare global {
  var codemap: typeof serve | undefined;
}

const standIn = (name: string) => `${HERE}/stand-ins/${name}.ts`;
const standIns = {
  "node:fs": standIn("fs"),
  "node:fs/promises": standIn("fs-promises"),
  "node:child_process": standIn("child-process"),
  ws: standIn("ws"),
};

/** The file's code with its counting calls, or as it is when they can't be added. */
function load(path: string) {
  const name = short(path);
  const source = readFileSync(path, "utf8");
  files.set(name, { at: Date.now() });
  dirty.files++;
  try {
    return instrument(source, { add: addFn(name, "server"), addCatch: addCatch(name), standIns });
  } catch (error) {
    const uncounted = `Its functions could not be counted: ${(error as Error).message}`;
    files.set(name, { at: Date.now(), uncounted });
    return source;
  }
}

globalThis.codemap = serve;
watchFetch();
plugin({
  name: "code map",
  setup(build) {
    build.onLoad({ filter: inFolder }, ({ path }) => ({ contents: load(path), loader: "ts" }));
  },
});
