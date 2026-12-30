// What the map knows: which files were loaded or read, which functions ran, and which errors were caught.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  CatchPlace,
  LoadedFile,
  MappedFunction,
  ReadFile,
  Side,
  Trouble,
} from "../shared/codemap.ts";
import type { FoundCatch, FoundFunction } from "./instrument.ts";

export const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = dirname(dirname(HERE));
export const PAGE = join(ROOT, "src/web");
const CRASH = join(ROOT, "data/last-crash.json");
export const started = Date.now();
export const short = (path: string) => relative(ROOT, path);
const exactly = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The code the map counts: this folder's, but not the installed packages or the map itself. */
export const inFolder = new RegExp(
  `^${exactly(ROOT)}/(?!node_modules/|${exactly(short(HERE))}/).*\\.ts$`,
);

export const fns: MappedFunction[] = [];
export const catches: CatchPlace[] = [];
export const count: number[] = [];
export const last: number[] = [];
export const fresh: number[] = [];
export const firstAt: number[] = [];
let order: number[] = []; // functions that ran since the last update, in the order they first ran
export const takeOrder = () => {
  const now = order;
  order = [];
  return now;
};
export const files = new Map<string, LoadedFile>(); // by path, like the reads
export const reads = new Map<string, ReadFile>();
export const errors: Trouble[] = [];
export const dirty = { files: 0, reads: 0, errors: 0, programs: 0 }; // goes up with each change

declare global {
  var __cm: (id: number) => void;
  var __cmCatch: (id: number, error: unknown) => void;
  var __cmCaught: (id: number, then: unknown) => unknown;
}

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
export const addFn = (file: string, side: Side) => (f: FoundFunction) => {
  count.push(0);
  last.push(0);
  fresh.push(0);
  firstAt.push(0);
  return fns.push({ file, side, ...f }) - 1;
};
export const addCatch = (file: string) => (c: FoundCatch) => catches.push({ file, ...c }) - 1;

// ---- an error was caught, or was not
const seen = new WeakMap<object, Trouble>();
function origin(error?: Error) {
  // the first line of the stack that is in this folder
  for (const line of String(error?.stack ?? "").split("\n")) {
    const m = line.match(/(?:file:\/\/)?(\/[^():]+):(\d+):\d+\)?$/);
    if (m?.[1].startsWith(`${ROOT}/`) && !m[1].startsWith(`${HERE}/`))
      return { file: short(m[1]), line: Number(m[2]) };
  }
}
function trouble(thrown: unknown, by?: CatchPlace, crash?: boolean) {
  const error = thrown as Error | undefined; // almost always; the rest is allowed for below
  dirty.errors++;
  const known = error && typeof error === "object" ? seen.get(error) : undefined;
  if (known) {
    Object.assign(known, { by, crash });
    return known;
  } // passed on, and caught again further out
  const entry: Trouble = {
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
    ? (error: unknown) => {
        trouble(error, catches[id]);
        return then(error);
      }
    : then;
// An error nobody caught ends the server, so it is written down for the next start to show.
process.on("uncaughtExceptionMonitor", (error) => {
  try {
    mkdirSync(dirname(CRASH), { recursive: true });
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
function noteRead(path: unknown) {
  const p = path instanceof URL && path.protocol === "file:" ? fileURLToPath(path) : path;
  if (typeof p !== "string" || !p.startsWith(`${ROOT}/`)) return;
  const r = reads.get(short(p)) ?? { n: 0, at: 0 };
  r.n++;
  r.at = Date.now();
  reads.set(short(p), r);
  dirty.reads++;
}
/** The same function, which takes note of the path it is given. */
export const noting = <F extends (path: never, ...rest: never[]) => unknown>(read: F) =>
  ((path, ...rest) => {
    noteRead(path);
    return read(path, ...rest);
  }) as F;

for (const name of readdirSync(HERE, { recursive: true, encoding: "utf8" }))
  if (name.endsWith(".ts") && name !== "browser.ts")
    files.set(short(join(HERE, name)), {
      at: started,
      uncounted: "It is part of the map, so it does not count itself.",
    });
