// What the map can know about programs it cannot see inside: when each starts and ends, how much goes through its
// pipes, and what is asked of an address.
import { type ChildProcess, execFile } from "node:child_process";
import { statSync } from "node:fs";
import { basename } from "node:path";
import type { Readable, Writable } from "node:stream";
import type { OpenedFile, Program } from "../../../contract/codemap.ts";
import { dirty, ROOT, short } from "./core.ts";

export const programs = new Map<string, Program>(); // by name
export const opened = new Map<string, OpenedFile>(); // files such a program holds open

function of(name: string, kind: Program["kind"]) {
  const p: Program = programs.get(name) ?? {
    name,
    kind,
    starts: 0,
    running: [],
    sent: 0,
    got: 0,
    failed: 0,
  };
  programs.set(name, p);
  dirty.programs++;
  return p;
}
function failed(p: Program, end: string) {
  p.failed++;
  p.failedAt = Date.now();
  p.end = end;
}

// ---- programs the page starts
type Chunk = string | Uint8Array | null | undefined;
const sizeOf = (chunk: unknown) =>
  typeof chunk === "string" || chunk instanceof Uint8Array ? Buffer.byteLength(chunk) : 0;

function countPipes({ stdin, stdout, stderr }: ChildProcess, p: Program) {
  const moved = (way: "sent" | "got", chunk: unknown) => {
    p[way] += sizeOf(chunk);
    p.at = Date.now();
    dirty.programs++;
  };
  for (const pipe of [stdout, stderr] as (Readable | null)[]) {
    if (!pipe) continue;
    const push = pipe.push.bind(pipe);
    pipe.push = (chunk: Chunk, encoding?: BufferEncoding) => {
      moved("got", chunk);
      return push(chunk, encoding);
    };
  }
  if (!stdin) return;
  const pipe = stdin as unknown as Record<"write" | "end", (...all: unknown[]) => unknown>;
  for (const way of ["write", "end"] as const) {
    const real = pipe[way].bind(stdin as Writable);
    pipe[way] = (...all) => {
      moved("sent", all[0]);
      return real(...all);
    };
  }
}

function started(child: ChildProcess) {
  const p = of(basename(child.spawnfile ?? "unknown"), "program");
  p.starts++;
  p.at = Date.now();
  p.path = child.spawnfile;
  const given = child.spawnargs?.slice(1).filter((a) => a.startsWith(`${ROOT}/`)) ?? [];
  if (given.length) p.given = given.map(short); // folders and files of ours that it was handed
  if (child.pid === undefined) return failed(p, "could not start");
  p.running.push(child.pid);
  countPipes(child, p);
  child.once("exit", (code, signal) => {
    dirty.programs++;
    p.running = p.running.filter((x) => x !== child.pid);
    p.ended = Date.now();
    const end = signal ? `stopped by ${signal}` : `ended with code ${code}`;
    if (code || (signal && !child.killed)) failed(p, end);
    else p.end = end; // a stop the page asked for is not a failure
  });
  if (child.spawnfile?.startsWith(`${ROOT}/`))
    for (const wait of [1500, 6000]) setTimeout(() => void holds(child, p), wait).unref();
}

/** The same function, whose every program is followed. */
export const following = <F extends (...all: never[]) => ChildProcess>(start: F) =>
  ((...all) => {
    const child = start(...all);
    started(child);
    return child;
  }) as F;

// Which files of this folder a running program has open, and where it listens, as the system reports it.
async function holds(child: ChildProcess, p: Program) {
  if (child.exitCode !== null || child.signalCode) return;
  const list = await new Promise<string>((done) =>
    execFile("lsof", ["-nP", "-Fn", "-p", String(child.pid)], { maxBuffer: 3e7 }, (_e, out) =>
      done(out ?? ""),
    ),
  );
  for (const line of list.split("\n")) {
    const held = line.slice(1);
    if (/^n127\.0\.0\.1:\d+$/.test(line)) {
      p.listens = [...new Set([...(p.listens ?? []), held])];
      dirty.programs++;
    }
    if (!held.startsWith(`${ROOT}/`)) continue;
    if (!statSync(held, { throwIfNoEntry: false })?.isFile()) continue; // the folder it runs in
    opened.set(short(held), { by: p.name, at: Date.now() });
    dirty.reads++;
  }
}

// ---- addresses the page asks
/** Notes a question to an address, and gives what to call with the answer. */
export function ask(url: URL, what: string) {
  const p = of(url.host, "address");
  p.starts++;
  p.at = Date.now();
  p.path = `${what} ${url.pathname}`;
  return (end: string, bad = false) => {
    if (bad) failed(p, end);
    else p.end = end;
    p.ended = Date.now();
    dirty.programs++;
  };
}

export function watchFetch() {
  const real = globalThis.fetch;
  const watched = async (...[input, init]: Parameters<typeof fetch>) => {
    const { url, method } =
      input instanceof Request ? input : { url: String(input), method: "GET" };
    const answer = ask(new URL(url), init?.method ?? method);
    try {
      const response = await real(input, init);
      answer(`answered HTTP ${response.status}`, !response.ok);
      return response;
    } catch (error) {
      answer(`broke off: ${(error as Error)?.message ?? error}`, true);
      throw error;
    }
  };
  globalThis.fetch = Object.assign(watched, real);
}
