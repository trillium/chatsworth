// Starts the page on a port of its own, with throwaway files for notes and misses.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PORT = process.env.CHATSWORTH_PORT ?? "4410";
const MAP = ["--preload", "./src/codemap/start.ts"];

export type Server = Awaited<ReturnType<typeof startServer>>;

// Your settings, with stand-ins for a program of your own and, if asked, for the click detector.
function standIns(folder: string, detector: boolean) {
  const file = resolve(ROOT, process.env.CHATSWORTH_CONFIG ?? "chatsworth.config.json");
  const settings = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const own = join(folder, "config.json");
  const run = (name: string) => [process.execPath, join(ROOT, "e2e", name)];
  const tasks = {
    say: ["read my tasks"],
    does: "Reads two made-up tasks.",
    command: run("tasks.ts"),
    reads: "list",
    start: "tasks are open",
  };
  const clicks = detector ? { command: run("detector.ts") } : {};
  writeFileSync(own, JSON.stringify({ ...settings, keepMisses: true, tools: [tasks], clicks }));
  return own;
}

export async function startServer({ map = false, detector = false } = {}) {
  const folder = mkdtempSync(join(tmpdir(), "chatsworth-"));
  const notes = join(folder, "notes.jsonl");
  const child = spawn(process.execPath, [...(map ? MAP : []), "src/server/main.ts"], {
    cwd: ROOT,
    env: {
      ...process.env,
      CHATSWORTH_CONFIG: standIns(folder, detector),
      CHATSWORTH_PORT: PORT,
      CHATSWORTH_NOTES: notes,
      CHATSWORTH_MISSES: join(folder, "misses"),
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  let said = "";
  await new Promise<void>((resolve, reject) => {
    child.once("exit", (code) => reject(new Error(`the server ended with code ${code}`)));
    child.stdout.on("data", (data) => {
      said += data;
      if (said.includes("listening")) resolve();
    });
  });
  const url = said.match(/open (\S+)/)?.[1] ?? "";
  return { url, notes, child, stop: () => child.kill() };
}
