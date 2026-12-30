// What the map can know about programs it cannot see inside: Node announces each start and each request
// (node:diagnostics_channel), and each pipe keeps its own count of bytes.
import { execFile } from "node:child_process";
import dc from "node:diagnostics_channel";
import { statSync } from "node:fs";
import { basename } from "node:path";
import { dirty, ROOT, short } from "./core.js";

export const programs = new Map(); // name -> { kind, starts, running, sent, got, failed, ... }
export const opened = new Map(); // files such a program holds open -> { by, at }
const live = new Set();
let own = false; // true while the map starts a helper of its own, which is not the page's doing

function of(name, kind) {
  if (!programs.has(name))
    programs.set(name, { name, kind, starts: 0, running: [], sent: 0, got: 0, failed: 0 });
  dirty.programs++;
  return programs.get(name);
}
export const quietly = (file, args) =>
  new Promise((done) => {
    own = true;
    try {
      execFile(file, args, { maxBuffer: 3e7 }, (_e, out) => done(out ?? ""));
    } finally {
      own = false;
    }
  });

dc.subscribe("child_process", ({ process: child }) => {
  if (own) return;
  setImmediate(() => {
    // by now it has its name and number
    const p = of(basename(child.spawnfile ?? "unknown"), "program"),
      c = { child, p, got: 0, sent: 0 };
    p.starts++;
    p.at = Date.now();
    p.path = child.spawnfile;
    const given = (child.spawnargs ?? [])
      .slice(1)
      .filter((a) => a.startsWith(`${ROOT}/`))
      .map(short); // folders and files of ours that it was handed
    if (given.length) p.given = given;
    if (child.pid === undefined) {
      p.failed++;
      p.failedAt = Date.now();
      p.end = "could not start";
      return;
    }
    live.add(c);
    p.running.push(child.pid);
    const over = (code, signal) => {
      flow(c);
      live.delete(c);
      dirty.programs++;
      p.running = p.running.filter((x) => x !== child.pid);
      p.ended = Date.now();
      p.end = signal ? `stopped by ${signal}` : `ended with code ${code}`;
      if (code || (signal && !child.killed)) {
        p.failed++;
        p.failedAt = Date.now();
      } // a stop the page asked for is not a failure
    };
    if (child.exitCode !== null) return over(child.exitCode);
    child.once("exit", over);
    if (child.spawnfile?.startsWith(`${ROOT}/`))
      for (const wait of [1500, 6000]) setTimeout(() => void holds(child, p.name), wait).unref();
  });
});

// Which files of this folder a running program has open, as macOS reports it.
async function holds(child, by) {
  if (child.exitCode !== null || child.signalCode) return;
  for (const line of (
    await quietly("/usr/sbin/lsof", ["-nP", "-Fn", "-p", String(child.pid)])
  ).split("\n")) {
    if (/^n127\.0\.0\.1:\d+$/.test(line)) {
      const p = programs.get(by);
      p.listens = [...new Set([...(p.listens ?? []), line.slice(1)])];
      dirty.programs++;
    }
    if (!line.startsWith(`n${ROOT}/`)) continue;
    if (!statSync(line.slice(1), { throwIfNoEntry: false })?.isFile()) continue; // the folder it runs in
    opened.set(short(line.slice(1)), { by, at: Date.now() });
    dirty.reads++;
  }
}

function flow(c) {
  const got = (c.child.stdout?.bytesRead ?? 0) + (c.child.stderr?.bytesRead ?? 0),
    sent = c.child.stdin?.bytesWritten ?? 0;
  if (got === c.got && sent === c.sent) return;
  c.p.got += got - c.got;
  c.p.sent += sent - c.sent;
  c.got = got;
  c.sent = sent;
  c.p.at = Date.now();
  dirty.programs++;
}
export const flows = () => {
  for (const c of live) flow(c);
};

const asked = new WeakMap();
const request = (name, path, key) => {
  const p = of(name, "address");
  p.starts++;
  p.at = Date.now();
  p.path = path;
  asked.set(key, p);
};
const answer = (key, end, bad) => {
  const p = asked.get(key);
  if (!p) return;
  p.end = end;
  p.ended = Date.now();
  if (bad) {
    p.failed++;
    p.failedAt = Date.now();
  }
  dirty.programs++;
};
dc.subscribe("undici:request:create", ({ request: r }) =>
  request(String(r.origin).replace(/^https?:\/\//, ""), `${r.method} ${r.path}`, r),
);
dc.subscribe("undici:request:headers", ({ request: r, response }) =>
  answer(r, `answered HTTP ${response.statusCode}`, response.statusCode >= 400),
);
dc.subscribe("undici:request:error", ({ request: r, error }) =>
  answer(r, `broke off: ${error?.message ?? error}`, true),
);
dc.subscribe("http.client.request.start", ({ request: r }) =>
  request(String(r.getHeader("host") ?? r.host), `${r.method} ${r.path}`, r),
);
