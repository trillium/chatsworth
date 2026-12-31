// How well a round came through, and where the sound is in it.
// The measures are those of parrot.py (https://github.com/chaosparrot/parrot.py, MIT), which trains on the result.
import type { Quality, Sample, Wanted } from "../../../contract/samples.ts";

const RATE = 16_000;
const FRAME = 240; // samples in 15 ms, the step between the windows that a model hears
export const FRAME_MS = 15;
const FULL = 32_767;
const STEPS = 100;

/** How loud each 15 ms is. */
export function loudness(pcm: Buffer): number[] {
  const frames = Math.floor(pcm.length / 2 / FRAME);
  return Array.from({ length: frames }, (_, f) => {
    let sum = 0;
    for (let i = 0; i < FRAME; i++) sum += pcm.readInt16LE((f * FRAME + i) * 2) ** 2;
    return Math.sqrt(sum / FRAME);
  });
}

/** The value that this share of them lies under, read between the two nearest. */
function under(values: number[], share: number) {
  const sorted = values.toSorted((a, b) => a - b);
  const at = (sorted.length - 1) * share;
  const low = sorted[Math.floor(at)] ?? 0;
  return low + ((sorted[Math.ceil(at)] ?? 0) - low) * (at % 1);
}

/** Where the sound is: well above the quiet of its own round, with a little of what is around it. */
export function spansOf(loud: number[]): [number, number][] {
  const least = Math.max(under(loud, 0.1) * 3, 100);
  const spans: [number, number][] = [];
  for (const [i, one] of loud.entries()) {
    if (one <= least) continue;
    const from = Math.max(0, i - 2);
    const to = Math.min(loud.length, i + 5);
    const last = spans.at(-1);
    if (last && from <= last[1] + 3) last[1] = Math.max(last[1], to);
    else spans.push([from, to]);
  }
  return spans.map(([from, to]) => [from * FRAME_MS, to * FRAME_MS]);
}

const decibels = (loud: number) => 20 * Math.log10(Math.max(loud, 0.0001) / FULL);
const tenth = (n: number) => Math.round(n * 10) / 10;

/** Twice the spread of the loudness, which is how parrot.py reckons what stands out from the quiet. */
function clearness(loud: number[]) {
  const all = loud.slice(1).map((one, i) => decibels(Math.hypot(one, loud[i] ?? 0) / Math.SQRT2));
  const middle = all.reduce((sum, one) => sum + one, 0) / Math.max(all.length, 1);
  return (
    2 * Math.sqrt(all.reduce((sum, one) => sum + (one - middle) ** 2, 0) / Math.max(all.length, 1))
  );
}

/** parrot.py's own tests found that models get worse below this. */
const CLEAR = 10;

/** Why a round is no good to learn from, or nothing when it is. */
export function wrongWith(wanted: Wanted, quality: Quality, heard: number, seconds: number) {
  if (seconds < 1) return "No sound arrived from the microphone.";
  if (quality.missing > 0.5) return `${quality.missing} seconds went missing on the way.`;
  if (quality.blank > 0.1)
    return "Part of it is blank. The microphone was off, or a filter cut it.";
  if (quality.clipped > 0.01) return "It was too loud. Move back from the microphone a little.";
  if (wanted.label === "silence" && heard > seconds / 5) return "It was not quiet.";
  if (wanted.label === "background_noise_talking" && heard < seconds / 5)
    return "There was not enough talking in it.";
  if (wanted.background) return undefined;
  if (!heard) return "I could not hear the sound.";
  if (quality.clear < CLEAR) return "The sound did not stand out. Leave a short gap between each.";
  return undefined;
}

/** All there is to say about a round. `missing` counts the seconds that never arrived. */
export function measure(
  wanted: Wanted,
  pcm: Buffer,
  missing: number,
): Omit<Sample, "id" | "at" | "keep"> {
  const loud = loudness(pcm);
  const seconds = tenth(pcm.length / 2 / RATE);
  let loudest = 0;
  let clipped = 0;
  for (let i = 0; i + 1 < pcm.length; i += 2) {
    const one = Math.abs(pcm.readInt16LE(i));
    loudest = Math.max(loudest, one);
    if (one >= FULL - 1) clipped++;
  }
  const quality: Quality = {
    missing: tenth(missing),
    blank: loud.filter((one) => one === 0).length / Math.max(loud.length, 1),
    clipped: clipped / Math.max(pcm.length / 2, 1),
    loudest: tenth(decibels(loudest)),
    floor: tenth(decibels(under(loud, 0.1))),
    clear: tenth(clearness(loud)),
  };
  const spans = spansOf(loud);
  const heard = spans.reduce((sum, [from, to]) => sum + to - from, 0) / 1000;
  const wide = loud.length / STEPS;
  const levels = Array.from({ length: STEPS }, (_, i) =>
    Math.max(0, ...loud.slice(Math.floor(i * wide), Math.ceil((i + 1) * wide))),
  ).map((one) => Number((one / FULL).toFixed(3)));
  return {
    ...wanted,
    seconds,
    quality,
    spans: wanted.background ? [] : spans,
    counts: wanted.background ? seconds : tenth(heard),
    why: wrongWith(wanted, quality, heard, seconds),
    levels,
  };
}
