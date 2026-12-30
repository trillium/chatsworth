// Starts the page on a port of its own, with a throwaway notes file.
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PORT = process.env.CHATSWORTH_PORT ?? "4410";
const MAP = ["--preload", "./src/codemap/start.ts"];

export type Server = Awaited<ReturnType<typeof startServer>>;

export async function startServer({ map = false } = {}) {
  const notes = join(mkdtempSync(join(tmpdir(), "chatsworth-")), "notes.jsonl");
  const child = spawn(process.execPath, [...(map ? MAP : []), "src/server/main.ts"], {
    cwd: ROOT,
    env: { ...process.env, CHATSWORTH_PORT: PORT, CHATSWORTH_NOTES: notes },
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
