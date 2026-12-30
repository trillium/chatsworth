// What the page did not understand: words and clicks, each with its sound and what you did next, one JSON object per
// line. They show which command was meant, so the page can be taught to accept it. Off until the settings say so.
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AfterMiss, Miss } from "../../contract/messages.ts";
import { config } from "./config.ts";
import { wav } from "./wav.ts";

const { on, folder } = config.misses;
const FILE = join(folder, "misses.jsonl");
const KEEP_MS = 60_000; // sound kept in memory, so a miss can take its own piece
const WAIT_MS = 30_000; // how long to watch for what you do next
const MOST = 200; // clips saved in one call

/** The newest first. */
export function readMisses(most = 100): Miss[] {
  if (!existsSync(FILE)) return [];
  const lines = readFileSync(FILE, "utf8").split("\n").filter(Boolean);
  return lines
    .slice(-most)
    .map((line) => JSON.parse(line))
    .reverse();
}

export function readClip(id: string) {
  const file = join(folder, `${id}.wav`);
  return /^[0-9a-f]{8}$/.test(id) && existsSync(file) ? readFileSync(file) : undefined;
}

type Waiting = { miss: Miss; timer: NodeJS.Timeout };

/** One per call. `setup` says what was switched on, and `saved` is called for each one written. */
export function watchMisses(setup: () => Miss["setup"], saved: () => void) {
  if (!on) return undefined;
  let sound: { at: number; pcm: Buffer }[] = [];
  let waiting: Waiting[] = [];
  let clips = 0;

  function write({ miss, timer }: Waiting) {
    clearTimeout(timer);
    waiting = waiting.filter((w) => w.miss !== miss);
    appendFileSync(FILE, `${JSON.stringify(miss)}\n`);
    saved();
  }
  function clipOf(id: string, from: number, to: number) {
    const heard = sound.filter((s) => s.at >= from - 600 && s.at <= to + 200);
    if (!heard.length || clips++ >= MOST) return false;
    writeFileSync(join(folder, `${id}.wav`), wav(Buffer.concat(heard.map((s) => s.pcm))));
    return true;
  }

  return {
    audio(pcm: Buffer) {
      const at = Date.now();
      sound.push({ at, pcm });
      while (sound[0] && sound[0].at < at - KEEP_MS) sound.shift();
    },
    /** `from` and `to` are when it was said, for its piece of sound. */
    add(
      what: Pick<Miss, "kind" | "heard" | "why" | "closest" | "prob">,
      from: number,
      to = Date.now(),
    ) {
      mkdirSync(folder, { recursive: true });
      const id = randomUUID().slice(0, 8);
      const at = new Date().toISOString();
      const miss: Miss = { id, at, ...what, setup: setup(), clip: clipOf(id, from, to), next: [] };
      const one: Waiting = { miss, timer: setTimeout(() => write(one), WAIT_MS) };
      waiting.push(one);
    },
    /** Something happened after it. If that was understood, the wait is over. */
    followed(did: Omit<AfterMiss, "after">, understood: boolean) {
      for (const { miss } of waiting) {
        const after = Number(((Date.now() - Date.parse(miss.at)) / 1000).toFixed(1));
        miss.next.push({ ...did, after });
      }
      if (understood) waiting.forEach(write);
    },
    close() {
      waiting.forEach(write);
      sound = [];
    },
  };
}
