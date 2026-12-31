import { expect, test } from "bun:test";
import { downsampler, isEcho, meaningful, spokenSentences } from "../speech/words.ts";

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

test("your sentence made of the voice's words is yours", () => {
  const said = [
    "I do not know the account, but it is your email.",
    "Say yes and you will have it.",
    "You can also say go next, stop, switch to Claude, or end call.",
  ];
  expect(isEcho("But you do know it.", said)).toBe(false);
  expect(isEcho("Yes, but it's my email.", said)).toBe(false);
  expect(isEcho("you can also say go next stop switch to Claude", said)).toBe(true);
  expect(isEcho("I do not know account but it is your email", said)).toBe(true);
});

test("an echo is still known when the recognizer splits a word", () => {
  expect(isEcho("ask the sub agent now", ["Ask the subagent now."])).toBe(true);
});
