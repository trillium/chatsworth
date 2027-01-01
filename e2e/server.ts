// Starts the page on a port of its own, with throwaway files for notes and misses.
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PORT = process.env.CHATSWORTH_PORT ?? "4410";
const MAP = ["--preload", "./backend/bun/codemap/start.ts"];
// How each backend is started. CHATSWORTH_BACKEND picks one, and another adds its line here.
const BACKENDS: Record<string, string[]> = { bun: [process.execPath, "backend/bun/main.ts"] };

export type Server = Awaited<ReturnType<typeof startServer>>;

/** Stand-ins for the models: where the one for Ollama listens. The one for Claude Code is a file in backend/bun/test. */
type Models = { ollama: string };

// Your settings, with stand-ins for a program of your own and, if asked, for the click detector and the models.
function standIns(folder: string, detector: boolean, trainer: string, models?: Models) {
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
  const claude = join(folder, "claude");
  const standIn = join(ROOT, "backend", "bun", "test", "stand-ins", "claude.ts");
  writeFileSync(claude, `#!/bin/sh\nexec "${process.execPath}" "${standIn}" "$@"\n`);
  chmodSync(claude, 0o755);
  const thinking = models && {
    claude: { ...settings.claude, command: claude },
    base: { url: models.ollama, model: "stand-in" },
    smart: { model: "opus", local: "stand-in-strong" },
  };
  const samples = { sounds: ["lip pop"], seconds: 3, trainer };
  const all = { ...settings, keepMisses: true, tools: [tasks], clicks, samples, ...thinking };
  writeFileSync(own, JSON.stringify(all));
  return own;
}

export async function startServer({
  map = false,
  detector = false,
  port = PORT,
  frontend = "web",
  models = undefined as Models | undefined,
  trainer = "",
  hosted = true,
} = {}) {
  const folder = mkdtempSync(join(tmpdir(), "chatsworth-"));
  const notes = join(folder, "notes.jsonl");
  const log = join(folder, "log.jsonl");
  const records = join(folder, "records.jsonl");
  const samples = join(folder, "samples");
  // A call may start Claude only while hosted models are on. Calls that pass `models` ask the Claude stand-in; the
  // others run the real Claude Code, as README.md says.
  writeFileSync(join(folder, "picks.json"), JSON.stringify({ hosted }));
  const name = process.env.CHATSWORTH_BACKEND ?? "bun";
  const [command, ...args] = BACKENDS[name] ?? [];
  if (!command) throw new Error(`no backend named "${name}"`);
  const child = spawn(command, [...(map ? MAP : []), ...args], {
    cwd: ROOT,
    env: {
      ...process.env,
      CHATSWORTH_CONFIG: standIns(folder, detector, trainer, models),
      CHATSWORTH_PORT: port,
      CHATSWORTH_FRONTEND: frontend,
      CHATSWORTH_NOTES: notes,
      CHATSWORTH_PICKS: join(folder, "picks.json"),
      CHATSWORTH_LOG: log,
      CHATSWORTH_RECORDS: records,
      CHATSWORTH_MISSES: join(folder, "misses"),
      CHATSWORTH_SAMPLES: samples,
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
  return { url, notes, log, records, samples, child, stop: () => child.kill() };
}
