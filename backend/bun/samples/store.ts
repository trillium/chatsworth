// Keeps the rounds: a WAV file and a JSON file for each, in a folder that git ignores.
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { Sample, Wanted } from "../../../contract/samples.ts";
import { config } from "../config.ts";
import { HEAD, wav } from "../wav.ts";
import { measure } from "./measure.ts";
import { needsOf, wantedFrom } from "./plan.ts";

const { folder, sounds } = config.samples;
const ID = /^[0-9a-f]{8}$/;
const file = (id: string, kind: "wav" | "json") => join(folder, `${id}.${kind}`);

/** Whole or not at all, so that a stop halfway leaves nothing broken behind. */
export function writeWhole(path: string, data: string | Buffer) {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  writeFileSync(`${path}.part`, data, { mode: 0o600 });
  renameSync(`${path}.part`, path);
}

/** The newest first. */
export function readSamples(): Sample[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => ID.test(name.replace(/\.json$/, "")))
    .map((name): Sample => JSON.parse(readFileSync(join(folder, name), "utf8")))
    .sort((a, b) => b.at.localeCompare(a.at));
}
export const readSample = (id: string) =>
  ID.test(id) && existsSync(file(id, "wav")) ? readFileSync(file(id, "wav")) : undefined;
/** Its sound alone, 16 kHz 16-bit mono. */
export const soundOf = (id: string) => readSample(id)?.subarray(HEAD);

export function saveSample(wanted: Wanted, pcm: Buffer, missing: number): Sample {
  const found = measure(wanted, pcm, missing);
  const id = randomUUID().slice(0, 8);
  const sample: Sample = { id, at: new Date().toISOString(), ...found, keep: !found.why };
  writeWhole(file(id, "wav"), wav(pcm));
  writeWhole(file(id, "json"), JSON.stringify(sample));
  return sample;
}

/** Your word after hearing it. A sound that nobody can find in its round stays out all the same: no trainer takes it. */
export function keepSample(id: string, keep: boolean): Sample | undefined {
  const sample = readSamples().find((one) => one.id === id);
  if (!sample) return undefined;
  sample.keep = keep && (sample.background || sample.spans.length > 0);
  writeWhole(file(id, "json"), JSON.stringify(sample));
  return sample;
}

export const wantedNow = () => wantedFrom(sounds, readSamples());
export const needsNow = () => needsOf(wantedNow(), readSamples());
