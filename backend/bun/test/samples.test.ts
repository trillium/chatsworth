// Sound samples: what is asked for and in which order, what counts, and the file that a trainer takes.
// The intent is the ability in .capabilities/take-sound-samples.md and train-on-your-samples.md.
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import type { Need, Sample, Wanted } from "../../../contract/samples.ts";
import { measure, spansOf } from "../samples/measure.ts";
import { askFor, BACKGROUNDS, enough, meant, needsOf, nextOf, waitsFor } from "../samples/plan.ts";
import { packOf } from "../samples/trainer.ts";
import { endsSampling, samplesFor } from "../samples/words.ts";

const POP: Wanted = { label: "lip_pop", name: "lip pop", background: false };
const CLICK: Wanted = { label: "tongue_click", name: "tongue click", background: false };
const [ROOM, TALK, QUIET] = BACKGROUNDS as [Wanted, Wanted, Wanted];
const ALL = [...BACKGROUNDS, POP, CLICK];

// How loud each 15 ms of one real lip pop is, as a microphone gave it.
const ONE_POP = [16, 22, 19, 22, 18, 24, 17, 562, 476, 143, 27, 21, 22, 16, 14, 12, 12, 11];

const kept = (wanted: Wanted, counts: number, keep = true): Sample => ({
  ...measure(wanted, Buffer.alloc(0), 0),
  id: "0",
  at: "",
  counts,
  keep,
});
const needs = (...samples: Sample[]) => needsOf(ALL, samples);

test("the voice asks for ten seconds of a sound, back to back", () => {
  expect(askFor(POP, 10)).toBe(
    "For the next 10 seconds, make the lip pop sound back to back, with a short gap between each.",
  );
  expect(askFor(TALK, 10)).toBe("For the next 10 seconds, talk the way you normally do.");
});

test("a pop is found where the trainer finds it", () => {
  expect(spansOf(ONE_POP)).toEqual([[75, 210]]); // what the trainer's own segments() gives for that recording
});

test("a microphone that is off is no quiet room", () => {
  const off = measure(QUIET, Buffer.alloc(320_000), 0);
  expect(off.why).toMatch(/blank/);
});

test("sound that never arrived makes a round bad", () => {
  expect(measure(QUIET, Buffer.alloc(320_000, 1), 2).why).toBe(
    "2 seconds went missing on the way.",
  );
});

test("a sound needs 41 seconds of itself and a background 60, of the rounds you keep", () => {
  const got = (one: Wanted, ...samples: Sample[]) =>
    enough(needs(...samples).find((need) => need.label === one.label) as Need);
  expect(got(POP, kept(POP, 41))).toBe(false);
  expect(got(POP, kept(POP, 41.3))).toBe(true);
  expect(got(POP, kept(POP, 30), kept(POP, 30, false))).toBe(false);
  expect(got(ROOM, kept(ROOM, 59.9))).toBe(false);
  expect(got(ROOM, kept(ROOM, 60))).toBe(true);
});

test("it asks for what is furthest behind, and not twice in a row for the same", () => {
  expect(nextOf(needs())?.label).toBe(ROOM.label);
  const begun = needs(kept(ROOM, 10), kept(TALK, 10), kept(QUIET, 10), kept(CLICK, 9));
  expect(nextOf(begun)?.label).toBe(POP.label);
  expect(nextOf(begun, POP.label)?.label).toBe(ROOM.label);
  const last = needs(...BACKGROUNDS.map((one) => kept(one, 60)), kept(CLICK, 50));
  expect(nextOf(last, POP.label)?.label).toBe(POP.label); // nothing else is left
});

test("training waits for the backgrounds and one whole sound", () => {
  expect(waitsFor(needs(kept(ROOM, 60), kept(POP, 50)))).toBe("It still needs talking, silence.");
  const backgrounds = BACKGROUNDS.map((one) => kept(one, 60));
  expect(waitsFor(needs(...backgrounds, kept(POP, 20)))).toBe("It still needs one whole sound.");
  expect(waitsFor(needs(...backgrounds, kept(POP, 50)))).toBeUndefined();
});

test("“the pop sound” is the one you have, and an unknown name is a new one", () => {
  expect(samplesFor("Sample the pop sound.")).toMatchObject({ id: "samples one", name: "pop" });
  expect(meant("pop", ALL)).toEqual(POP);
  expect(meant("door slam", ALL)).toEqual({
    label: "door_slam",
    name: "door slam",
    background: false,
  });
  expect(samplesFor("Sample some code for me.")).toBeUndefined();
});

test("rounds end by voice, also at the end of a round that is all talking", () => {
  expect(endsSampling("Stop sampling.")).toBe(true);
  expect(endsSampling("So I went to the shop and, well, stop sampling.")).toBe(true);
  expect(endsSampling("They stop sampling water in winter.")).toBe(false);
});

test("the sound pack holds the list, then every round in its order, then a checksum", () => {
  const [a, b, c] = [Buffer.from([1, 0]), Buffer.from([2, 0, 3, 0]), Buffer.from([4, 0])];
  const pack = packOf("Mine", "2026-12-31T00:00:00Z", [
    { label: "silence", sounds: [a, b] },
    { label: "lip_pop", sounds: [c] },
  ]);
  expect(pack.subarray(0, 8).toString()).toBe("PARROTSD");
  const end = 12 + pack.readUInt32BE(8);
  expect(JSON.parse(pack.subarray(12, end).toString())).toMatchObject({
    format: 1,
    sample_rate: 16000,
    sample_format: "s16le",
    channels: 1,
    classes: [
      { label: "silence", takes: [{ samples: 1 }, { samples: 2 }] },
      { label: "lip_pop", takes: [{ samples: 1 }] },
    ],
  });
  expect([...pack.subarray(end, -32)]).toEqual([1, 0, 2, 0, 3, 0, 4, 0]);
  const sum = createHash("sha256").update(pack.subarray(0, -32)).digest();
  expect(pack.subarray(-32).equals(sum)).toBe(true);
});
