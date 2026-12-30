import { expect, test } from "bun:test";
import { downsampler, isEcho, meaningful, spokenSentences } from "../src/speech/words.ts";

test("a cough is no turn, and a word is", () => {
  expect(meaningful("")).toBe(false);
  expect(meaningful("...")).toBe(false);
  expect(meaningful("What time is it?")).toBe(true);
});

test("the voice's own words are an echo", () => {
  const said = ["The moon is smaller than the Earth.", "It has no air."];
  expect(isEcho("the moon is smaller than the earth", said)).toBe(true);
  expect(isEcho("what about the sun", said)).toBe(false);
});

test("a reply is read out sentence by sentence", () => {
  expect(spokenSentences("The first one. And is this the second?").length).toBe(2);
});

test("48 kHz becomes 16 kHz, whatever the pieces", () => {
  const resample = downsampler(48000, 16000);
  const sound = Buffer.alloc(9600);
  const out = [sound.subarray(0, 3002), sound.subarray(3002)].map(resample);
  expect(Buffer.concat(out).length).toBeGreaterThanOrEqual(3190);
  expect(Buffer.concat(out).length).toBeLessThanOrEqual(3202);
});
