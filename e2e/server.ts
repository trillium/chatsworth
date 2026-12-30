// Starts the page on a port of its own, with a throwaway notes file.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PORT = process.env.CHATSWORTH_PORT ?? "4410";
const MAP = ["--preload", "./src/codemap/start.ts"];

export type Server = Awaited<ReturnType<typeof startServer>>;

// The settings, with a stand-in for the click detector. It keeps to a fixed plan of sounds.
function withDetector(folder: string) {
  const file = resolve(ROOT, process.env.CHATSWORTH_CONFIG ?? "chatsworth.config.json");
  const settings = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const own = join(folder, "config.json");
  const clicks = { command: [process.execPath, join(ROOT, "e2e/detector.ts")] };
  writeFileSync(own, JSON.stringify({ ...settings, clicks }));
  return { CHATSWORTH_CONFIG: own };
}

export async function startServer({ map = false, detector = false } = {}) {
  const folder = mkdtempSync(join(tmpdir(), "chatsworth-"));
  const notes = join(folder, "notes.jsonl");
  const child = spawn(process.execPath, [...(map ? MAP : []), "src/server/main.ts"], {
    cwd: ROOT,
    env: {
      ...process.env,
      ...(detector ? withDetector(folder) : {}),
      CHATSWORTH_PORT: PORT,
      CHATSWORTH_NOTES: notes,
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
