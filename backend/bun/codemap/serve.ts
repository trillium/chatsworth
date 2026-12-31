// What the page asks the map for: the folder as it is on disk, then small updates while the Files tab is open.
import { readdirSync, readFileSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import type { MapSnapshot, MapUpdate, Ran, TreeNode } from "../../../contract/codemap.ts";
import {
  addCatch,
  addFn,
  catches,
  count,
  dirty,
  errors,
  files,
  firstAt,
  fns,
  fresh,
  HERE,
  last,
  ROOT,
  reads,
  short,
  started,
  takeOrder,
} from "./core.ts";
import { erase } from "./erase.ts";
import { instrument } from "./instrument.ts";
import { opened, programs } from "./programs.ts";

let pageName = "frontend/web";
/** Says which folder the page's files come from. */
export function use(folder: string) {
  pageName = short(folder);
}
const kept = new Map<string, { source: string; code: string }>(); // page files, ready for the browser

// Code for the browser gets the same counting calls as code on the server. Gives nothing for a file it leaves alone,
// like the microphone's code, which runs apart from the page.
export function page(name: string, source: string) {
  if (name === "index.html")
    return source.replace(
      '<link rel="stylesheet"',
      '<script src="/codemap/browser.ts"></script>\n$&',
    );
  if (!/\.[jt]s$/.test(name) || /(^|\/)((files|mic|sw)\.|node_modules\/)/.test(name))
    return undefined;
  const file = join(pageName, name);
  const before = kept.get(name);
  if (before?.source === source) return before.code;
  for (const f of fns) if (f.file === file) f.old = true;
  const code = erase(instrument(source, { add: addFn(file, "browser"), addCatch: addCatch(file) }));
  kept.set(name, { source, code });
  return code;
}

// The comment a file opens with, or what its package says it is.
const TEXT = /\.(m?js|cjs|ts|css|html|md|sh|py|json|webmanifest)$/;
function about(path: string): string | undefined {
  try {
    const text = readFileSync(path, "utf8");
    if (path.endsWith("package.json")) return JSON.parse(text).description;
    if (path.endsWith(".md")) return text.replace(/^#+ /, "").split("\n")[0];
    const head = text.slice(0, 3000);
    const block = head.match(
      /^\s*(?:'use strict';\s*)?(?:\/\*\*?|<!doctype html>\s*<!--)([\s\S]*?)(?:\*\/|-->)/,
    );
    const lines = head.match(/^(?:#!.*\n)?(?:(?:\/\/|#) ?.*\n)+/);
    const found = block
      ? block[1].replace(/^\s*\* ?/gm, "")
      : lines
        ? lines[0].replace(/^#!.*\n/, "").replace(/^(?:\/\/|#) ?/gm, "")
        : "";
    return (
      found
        .trim()
        .split(/\n\s*\n/)[0]
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 400) || undefined
    );
  } catch {
    return undefined;
  }
}

function list(dir: string, only?: string[]): TreeNode[] {
  const here = readdirSync(dir, { withFileTypes: true }).filter(
    (e) => e.name !== ".DS_Store" && e.name !== ".git",
  );
  return here
    .flatMap((e): TreeNode[] => {
      const path = join(dir, e.name);
      const at = short(path);
      if (e.isDirectory())
        return !only || only.some((f) => f.startsWith(`${at}/`))
          ? [{ name: e.name, path: at, children: list(path, only) }]
          : [];
      const size = statSync(path, { throwIfNoEntry: false })?.size ?? 0;
      return !only || only.includes(at) ? [{ name: e.name, path: at, size }] : [];
    })
    .sort((a, b) => Number(!a.children) - Number(!b.children) || a.name.localeCompare(b.name));
}
// Of the installed packages, only the files that loaded.
function tree() {
  const loaded = [...files.keys()].filter((f) => f.startsWith("node_modules/"));
  return readdirSync(ROOT, { withFileTypes: true })
    .filter((e) => e.name !== ".DS_Store" && e.name !== ".git")
    .map((e) => {
      const path = join(ROOT, e.name);
      if (!e.isDirectory()) return { name: e.name, path: e.name, size: statSync(path).size };
      return {
        name: e.name,
        path: e.name,
        children: list(path, e.name === "node_modules" ? loaded : undefined),
      };
    });
}

const facts = () => ({
  files: Object.fromEntries(files),
  reads: Object.fromEntries(reads),
  opened: Object.fromEntries(opened),
});
function snapshot(): MapSnapshot {
  return {
    t: "all",
    now: Date.now(),
    started,
    page: pageName,
    tree: tree(),
    fns,
    catches,
    count,
    last,
    errors,
    programs: [...programs.values()],
    ...facts(),
  };
}

const watchers = new Set<ServerResponse>();
let timer: NodeJS.Timeout | undefined;
let was: Partial<typeof dirty> & { fns?: number } = {};
function update() {
  const m: MapUpdate = { t: "ran", now: Date.now() };
  // [function, how often since the last update, first time, last time], in the order they first ran
  const ran = takeOrder().map((id): Ran => {
    const n = fresh[id];
    fresh[id] = 0;
    return [id, n, firstAt[id], last[id]];
  });
  if (ran.length) m.ran = ran;
  if (dirty.files !== was.files || dirty.reads !== was.reads) Object.assign(m, facts());
  if (fns.length !== was.fns) Object.assign(m, { fns, catches });
  if (dirty.errors !== was.errors) m.errors = errors;
  if (dirty.programs !== was.programs) m.programs = [...programs.values()];
  was = { ...dirty, fns: fns.length };
  if (Object.keys(m).length === 2) return;
  const line = `data: ${JSON.stringify(m)}\n\n`;
  for (const w of watchers) w.write(line);
}

// Answers the page's /codemap/ requests. True if this was one.
export function answer(path: string, request: IncomingMessage, response: ServerResponse) {
  if (path === "/codemap/browser.ts") {
    response
      .writeHead(200, {
        "content-type": "text/javascript; charset=utf-8",
        "cache-control": "no-store",
      })
      .end(erase(readFileSync(join(HERE, "browser.ts"), "utf8")));
    return true;
  }
  if (path === "/codemap/about") {
    const file = new URL(request.url ?? "/", "http://x").searchParams.get("file") ?? "";
    const full = join(ROOT, file);
    const fine = full.startsWith(`${ROOT}/`) && TEXT.test(full);
    response
      .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
      .end(JSON.stringify({ about: fine ? about(full) : undefined }));
    return true;
  }
  if (path === "/codemap/counts") {
    response
      .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
      .end(JSON.stringify({ count }));
    return true;
  }
  if (path !== "/codemap/live") return false;
  response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
  const all = snapshot();
  if (watchers.size) update();
  else for (const id of takeOrder()) fresh[id] = 0;
  response.write(`data: ${JSON.stringify(all)}\n\n`);
  watchers.add(response);
  timer ??= setInterval(update, 250);
  request.on("close", () => {
    watchers.delete(response);
    if (!watchers.size) {
      clearInterval(timer);
      timer = undefined;
    }
  });
  return true;
}
