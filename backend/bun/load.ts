// How busy the server is. Read twice a second during a call, from the system's own tools (no admin rights needed). The graphics and memory readings are macOS's.
import { execFile } from "node:child_process";
import os from "node:os";
import type { Load, LoadNow, Tool } from "../../contract/messages.ts";

const TOOLS: Tool[] = ["speech", "claude", "ollama"];
type Sample = {
  at: number;
  cpu: { idle: number; all: number };
  time: Record<Tool, number>;
  memory: Record<Tool, number>;
};
type Reading = LoadNow & { cpu: number; gpu: number };

const run = (file: string, args: string[]) =>
  new Promise<string>((done) =>
    execFile(file, args, { maxBuffer: 8e6 }, (_e, out) => done(out ?? "")),
  );
const seconds = (clock: string) =>
  clock.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
const samples: Reading[] = [];
const listeners = new Set<(now: LoadNow) => void>();
let timer: NodeJS.Timeout | undefined;
let last: Sample | undefined;

function cpu() {
  let idle = 0;
  let all = 0;
  for (const { times } of os.cpus()) {
    idle += times.idle;
    for (const t of Object.values(times)) all += t;
  }
  return { idle, all };
}

async function sample() {
  const [gpuText, processes, memory] = await Promise.all([
    run("/usr/sbin/ioreg", ["-r", "-d", "1", "-w", "0", "-c", "IOAccelerator"]),
    run("/bin/ps", ["-Axwwo", "pid=,ppid=,time=,rss=,command="]),
    run("/usr/bin/vm_stat", []),
  ]);
  const now: Sample = {
    at: Date.now(),
    cpu: cpu(),
    time: { speech: 0, claude: 0, ollama: 0 },
    memory: { speech: 0, claude: 0, ollama: 0 },
  };
  for (const line of processes.split("\n")) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\d+)\s+(.*)$/);
    if (!m) continue;
    const [, , parent, time = "", kilobytes, command = ""] = m;
    const mine = Number(parent) === process.pid;
    const tool: Tool | undefined =
      mine && command.includes("pi-speech")
        ? "speech"
        : mine && /(^|\/)claude /.test(command)
          ? "claude"
          : /ollama|llama-server/i.test(command)
            ? "ollama"
            : undefined;
    if (tool) {
      now.time[tool] += seconds(time);
      now.memory[tool] += Number(kilobytes) / 1048576;
    }
  }
  const pages = (name: string) => Number(memory.match(new RegExp(`${name}:\\s+(\\d+)`))?.[1] ?? 0);
  const size = Number(memory.match(/page size of (\d+)/)?.[1] ?? 16384);
  const reading = {
    from: last?.at ?? now.at,
    at: now.at,
    gpu: Number(gpuText.match(/"Device Utilization %"=(\d+)/)?.[1] ?? Number.NaN),
    memoryUsed:
      ((pages("Pages active") + pages("Pages wired down") + pages("Pages occupied by compressor")) *
        size) /
      2 ** 30,
    memoryAll: os.totalmem() / 2 ** 30,
    cores: os.cpus().length,
    tools: {} as LoadNow["tools"],
  };
  if (last) {
    const wall = (now.at - last.at) / 1000;
    const cpu =
      100 * (1 - (now.cpu.idle - last.cpu.idle) / Math.max(1, now.cpu.all - last.cpu.all));
    for (const tool of TOOLS)
      reading.tools[tool] = {
        cores: Math.max(0, (now.time[tool] - last.time[tool]) / wall),
        memory: now.memory[tool],
      };
    const whole = { ...reading, cpu };
    samples.push(whole);
    samples.splice(0, samples.length - 400);
    for (const tell of listeners) tell(whole);
  }
  last = now;
}

export function watchLoad(tell: (now: LoadNow) => void) {
  listeners.add(tell);
  if (!timer) {
    const loop = async () => {
      await sample().catch(() => {});
      if (listeners.size) timer = setTimeout(loop, 500);
      else {
        timer = undefined;
        last = undefined;
      }
    };
    timer = setTimeout(loop, 0);
  }
  return () => listeners.delete(tell);
}

// The load while something ran. A step shorter than half a second gets the reading that covers it.
export function loadBetween(from: number, to: number): Load | undefined {
  let hits = samples.filter((s) => s.at >= from && s.from <= to);
  if (!hits.length && samples.length)
    hits = [samples.reduce((a, b) => (Math.abs(b.at - from) < Math.abs(a.at - from) ? b : a))];
  const [first] = hits;
  if (!first) return undefined;
  const mean = (pick: (s: Reading) => number) =>
    hits.reduce((sum, s) => sum + pick(s), 0) / hits.length;
  const used = (tool: Tool) => mean((s) => s.tools[tool]?.cores ?? 0);
  const tools = { speech: used("speech"), claude: used("claude"), ollama: used("ollama") };
  return { cpu: mean((s) => s.cpu), gpu: mean((s) => s.gpu), cores: first.cores, tools };
}
