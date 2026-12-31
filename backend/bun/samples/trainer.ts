// Sends the rounds you kept to a trainer of your own and follows what becomes of them. It takes one file, a sound pack:
// "PARROTSD", the length of a list, the list as JSON, the sound of every round, and a checksum.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { SampleBook, Training } from "../../../contract/samples.ts";
import { config } from "../config.ts";
import { enough, waitsFor } from "./plan.ts";
import { needsNow, readSamples, soundOf, writeWhole } from "./store.ts";

const { trainer, folder } = config.samples;
const FILE = join(folder, "training.json");
const TYPE = "application/vnd.parrot.soundpack";
const LOOK_MS = 2000; // the least time between two looks at a training that runs
const WAIT_MS = 15_000;

type Rounds = { label: string; sounds: Buffer[] }[];

/** The one file that a trainer takes. */
export function packOf(name: string, at: string, rounds: Rounds): Buffer {
  const list = {
    format: 1,
    name,
    created: at,
    sample_rate: 16_000,
    sample_format: "s16le",
    channels: 1,
    classes: rounds.map(({ label, sounds }) => ({
      label,
      takes: sounds.map((pcm) => ({ samples: pcm.length / 2 })),
    })),
  };
  const text = Buffer.from(JSON.stringify(list));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(text.length);
  const body = Buffer.concat([
    Buffer.from("PARROTSD"),
    length,
    text,
    ...rounds.flatMap((r) => r.sounds),
  ]);
  return Buffer.concat([body, createHash("sha256").update(body).digest()]);
}

async function ask(path: string, more?: RequestInit) {
  const answer = await fetch(new URL(path, trainer), {
    signal: AbortSignal.timeout(WAIT_MS),
    ...more,
  });
  const said = (await answer.json().catch(() => ({}))) as Record<string, unknown>;
  if (!answer.ok)
    throw new Refused(answer.status, String(said.error ?? `It said ${answer.status}`));
  return said;
}
class Refused extends Error {
  readonly status: number;
  constructor(status: number, why: string) {
    super(why);
    this.status = status;
  }
}

const read = (): Training | undefined =>
  existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : undefined;
const keep = (training: Training) => {
  writeWhole(FILE, JSON.stringify(training));
  return training;
};
export const runs = (training?: Training) =>
  Boolean(training && training.state !== "done" && training.state !== "failed");

let looked = 0;
/** The last training, as it is now. */
export async function trainingNow(): Promise<Training | undefined> {
  const last = read();
  if (!last || !trainer || !runs(last) || Date.now() - looked < LOOK_MS) return last;
  looked = Date.now();
  try {
    const now = await ask(`/jobs/${last.id}`);
    return keep({ ...last, ...now, id: last.id, at: last.at, labels: last.labels });
  } catch (error) {
    // One that it no longer knows is over. Anything else may pass, so the next look decides.
    if (!(error instanceof Refused && error.status === 404)) return last;
    return keep({
      ...last,
      state: "failed",
      message: "The trainer no longer knows this training.",
    });
  }
}

export async function sampleBook(): Promise<SampleBook> {
  const needs = needsNow();
  const training = await trainingNow();
  const waits = runs(training) ? "A model is being trained now." : waitsFor(needs);
  return { samples: readSamples(), needs, trainer: Boolean(trainer), waits, training };
}

let sending = false;
/** Trains a model on every sound that has enough. Throws why not, in words to read out. */
export async function train(): Promise<Training> {
  if (!trainer) throw new Error("No trainer is named in the settings.");
  if (sending) throw new Error("They are on their way already.");
  sending = true;
  try {
    const { needs, samples, waits } = await sampleBook();
    if (waits) throw new Error(waits);
    const labels = needs.filter(enough).map((one) => one.label);
    const rounds = labels.map((label) => ({
      label,
      sounds: samples
        .filter((s) => s.keep && s.label === label)
        .reverse()
        .flatMap((s) => soundOf(s.id) ?? []),
    }));
    const at = new Date().toISOString();
    const { job } = await ask("/train", {
      method: "POST",
      headers: { "content-type": TYPE },
      body: new Uint8Array(packOf(`Chatsworth ${at.slice(0, 16)}`, at, rounds)),
      signal: AbortSignal.timeout(WAIT_MS * 8),
    });
    looked = 0;
    return keep({ id: String(job), at, labels, state: "queued" });
  } finally {
    sending = false;
  }
}
