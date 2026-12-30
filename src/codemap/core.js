// What the map knows: which files were loaded or read, which functions ran, and which errors were caught.
import fs from "node:fs";
import { registerHooks, stripTypeScriptTypes, syncBuiltinESMExports } from "node:module";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { instrument } from "./instrument.js";

export const HERE = dirname(fileURLToPath(import.meta.url)),
  ROOT = dirname(dirname(HERE)),
  PAGE = join(ROOT, "src/web");
const CRASH = join(ROOT, "data/last-crash.json");
export const started = Date.now();
export const short = (path) => relative(ROOT, path);

export const fns = []; // { file, name, line, inside, side }
export const catches = []; // { file, line, inside }
export const count = [],
  last = [],
  fresh = [],
  firstAt = [];
export let order = []; // functions that ran since the last update, in the order they first ran
export const takeOrder = () => {
  const now = order;
  order = [];
  return now;
};
export const files = new Map(); // path -> { how, at, uncounted? }
export const reads = new Map(); // path -> { n, at }
export const errors = [];
export const dirty = { files: 0, reads: 0, errors: 0, programs: 0 }; // goes up with each change

// ---- a function ran. This is all that happens each time.
globalThis.__cm = (id) => {
  const now = Date.now();
  count[id]++;
  last[id] = now;
  if (fresh[id]++ === 0) {
    firstAt[id] = now;
    order.push(id);
  }
};
export const addFn = (file, side) => (f) => {
  count.push(0);
  last.push(0);
  fresh.push(0);
  firstAt.push(0);
  return fns.push({ file, side, ...f }) - 1;
};
export const addCatch = (file) => (c) => catches.push({ file, ...c }) - 1;

// ---- an error was caught, or was not
const seen = new WeakMap();
function origin(error) {
  // the first line of the stack that is in this folder
  for (const line of String(error?.stack ?? "").split("\n")) {
    const m = line.match(/(?:file:\/\/)?(\/[^():]+):(\d+):\d+\)?$/);
    if (m && m[1].startsWith(`${ROOT}/`) && !m[1].startsWith(`${HERE}/`))
      return { file: short(m[1]), line: Number(m[2]) };
  }
}
function trouble(error, by, crash) {
  dirty.errors++;
  const known = error && typeof error === "object" ? seen.get(error) : undefined;
  if (known) {
    Object.assign(known, { by, crash });
    return known;
  } // passed on, and caught again further out
  const entry = {
    id: (errors.at(-1)?.id ?? 0) + 1,
    at: Date.now(),
    kind: String(error?.name ?? "Error"),
    message: String(error?.message ?? error ?? "no details").slice(0, 300),
    from: origin(error) ?? by,
    by,
    crash,
  };
  errors.push(entry);
  if (errors.length > 60) errors.shift();
  if (error && typeof error === "object") seen.set(error, entry);
  return entry;
}
globalThis.__cmCatch = (id, error) => {
  trouble(error, catches[id]);
};
globalThis.__cmCaught = (id, then) =>
  typeof then === "function"
    ? (error) => {
        trouble(error, catches[id]);
        return then(error);
      }
    : then;
// An error nobody caught ends the server, so it is written down for the next start to show.
export const { readFileSync, writeFileSync } = fs; // the plain ones, which the map uses for itself
process.on("uncaughtExceptionMonitor", (error) => {
  try {
    fs.mkdirSync(dirname(CRASH), { recursive: true });
    writeFileSync(CRASH, JSON.stringify(trouble(error, undefined, true)));
  } catch {
    /* nowhere to keep it */
  }
});
try {
  errors.push({ ...JSON.parse(readFileSync(CRASH, "utf8")), id: 1, before: true });
} catch {
  /* the last run did not crash */
}

// ---- the server read a file
function noteRead(path) {
  const p =
    path instanceof URL && path.protocol === "file:"
      ? fileURLToPath(path)
      : typeof path === "string"
        ? path
        : "";
  if (!p.startsWith(`${ROOT}/`)) return;
  const r = reads.get(short(p)) ?? { n: 0 };
  r.n++;
  r.at = Date.now();
  reads.set(short(p), r);
  dirty.reads++;
}
for (const [owner, name] of [
  [fs, "readFileSync"],
  [fs, "readFile"],
  [fs, "createReadStream"],
  [fs.promises, "readFile"],
]) {
  const real = owner[name];
  owner[name] = function (path, ...rest) {
    noteRead(path);
    return real.call(this, path, ...rest);
  };
}
syncBuiltinESMExports();

// ---- Node loads a file's code
registerHooks({
  load(url, context, next) {
    const result = next(url, context);
    if (!url.startsWith("file:")) return result;
    const path = fileURLToPath(url),
      inside = path.startsWith(`${ROOT}/`);
    const entry = { at: Date.now() },
      name = inside ? short(path) : path;
    files.set(name, entry);
    dirty.files++;
    if (path.startsWith(`${HERE}/`)) {
      entry.uncounted = "It is part of the map, so it does not count itself.";
      return result;
    }
    const script =
        result.format === "commonjs" || (result.format === undefined && path.endsWith(".js")),
      typed = result.format === "module-typescript";
    if (!inside) {
      entry.uncounted = "It is outside this folder, so its functions are not counted.";
      return result;
    }
    if (result.source == null || !(script || typed || result.format === "module")) {
      entry.uncounted = `It holds no functions to count (${result.format}).`;
      return result;
    }
    try {
      const text =
        typeof result.source === "string"
          ? result.source
          : Buffer.from(result.source).toString("utf8");
      const source = instrument(typed ? stripTypeScriptTypes(text) : text, {
        module: !script,
        add: addFn(name, "server"),
        addCatch: addCatch(name),
      });
      return { ...result, format: script ? result.format : "module", source, shortCircuit: true };
    } catch (error) {
      entry.uncounted = `Its functions could not be counted: ${error.message}`;
      return result;
    }
  },
});
for (const name of fs.readdirSync(HERE))
  if (name !== "browser.js")
    files.set(short(join(HERE, name)), {
      at: started,
      uncounted: "It is part of the map, so it does not count itself.",
    });
