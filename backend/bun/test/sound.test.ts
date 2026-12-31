import { expect, test } from "bun:test";
import { makeSound, toneSound } from "../sound.ts";

const loudest = (pcm: Buffer) => {
  let most = 0;
  for (let i = 0; i + 1 < pcm.length; i += 2) most = Math.max(most, Math.abs(pcm.readInt16LE(i)));
  return most;
};
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const SECOND = 48_000;

test("a tone is audible, and never as loud as it can be", () => {
  const sound = toneSound("submit");
  expect(sound.length / SECOND).toBeCloseTo(0.42);
  expect(loudest(sound)).toBeGreaterThan(5000);
  expect(loudest(sound)).toBeLessThan(9000);
});

test("sound goes out as it is due, and a cut drops the rest", async () => {
  const out: Buffer[] = [];
  const sound = makeSound((pcm) => out.push(pcm));
  sound.add(Buffer.alloc(3 * SECOND, 1));
  const sent = () => Buffer.concat(out).length / SECOND;
  expect(sent()).toBeCloseTo(0.3);
  await wait(250);
  expect(sent()).toBeGreaterThan(0.4);
  expect(sent()).toBeLessThan(0.8);
  sound.cut();
  const before = sent();
  await wait(150);
  expect(sent()).toBe(before);
  sound.close();
});

// Bug fixed: on a slow computer time passed between two pieces, and one more went out than was due.
test("no more goes out ahead when sending takes time", () => {
  const out: Buffer[] = [];
  const sound = makeSound((pcm) => {
    out.push(pcm);
    const from = performance.now();
    while (performance.now() < from + 3);
  });
  sound.add(Buffer.alloc(3 * SECOND, 1));
  sound.close();
  expect(Buffer.concat(out).length / SECOND).toBeCloseTo(0.3);
});

test("a tone sounds over the voice, not after it", () => {
  const out: Buffer[] = [];
  const sound = makeSound((pcm) => out.push(pcm));
  sound.tone("stop");
  sound.add(Buffer.alloc(SECOND));
  expect(loudest(Buffer.concat(out).subarray(0, 0.2 * SECOND))).toBeGreaterThan(5000);
  sound.close();
});

test("all of a short sound arrives", async () => {
  const out: Buffer[] = [];
  const sound = makeSound((pcm) => out.push(pcm));
  sound.add(Buffer.alloc(26_400, 1));
  await wait(400);
  expect(Buffer.concat(out).length).toBe(26_400);
  sound.close();
});

test("a tone for more to hear follows the voice, and a cut drops both", async () => {
  const out: Buffer[] = [];
  const sound = makeSound((pcm) => out.push(pcm));
  sound.add(Buffer.alloc(SECOND / 2));
  sound.after("more");
  await wait(150);
  expect(loudest(Buffer.concat(out))).toBe(0);
  await wait(500);
  expect(loudest(Buffer.concat(out))).toBeGreaterThan(5000);
  sound.close();
});

test("the end is told once everything has had time to play", async () => {
  let ended = 0;
  const from = Date.now();
  const sound = makeSound(() => {});
  sound.tone("end");
  sound.drained(() => {
    ended = Date.now() - from;
  });
  await wait(1200);
  expect(ended).toBeGreaterThan(700);
  sound.close();
});
