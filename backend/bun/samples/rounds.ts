// Rounds of sound samples in a call: the voice asks for one sound, a tone starts it, some seconds of the microphone are
// kept as they came, and how well they came through decides what is asked for next.
import type { ToPage } from "../../../contract/messages.ts";
import type { Sample, Wanted } from "../../../contract/samples.ts";
import type { Tone } from "../../../contract/tones.ts";
import { askFor, enough, needsOf, nextOf } from "./plan.ts";

const RATE = 32_000; // bytes in a second
const SETTLE_MS = 1000; // for the tone to be over, and out of the room
const WORDS_MS = 2500; // the longest wait for the last words of a round of talking
const LATE = 1.5; // how much longer than its sound a round may take
const LOOK_MS = 50;
const BAD_ROUNDS = 3; // in a row, and then it stops: you may have gone away

type Options = {
  seconds: number;
  /** One sound alone, or everything that a model needs. */
  only?: Wanted;
  wanted: () => Wanted[];
  samples: () => Sample[];
  save: (wanted: Wanted, pcm: Buffer, missing: number) => Sample;
  /** Reads something out. */
  tell: (text: string) => void;
  /** Whether the voice is still to be heard. */
  voice: () => boolean;
  /** Whether words are still being written down. */
  writing: () => boolean;
  tone: (kind: Tone) => void;
  send: (m: ToPage) => void;
  /** It ended by itself. */
  over: () => void;
  now?: () => number;
};

/** What the round just heard was like, in words. */
function said(sample: Sample) {
  if (sample.why) return sample.why;
  if (sample.background) return "Got it.";
  return `I heard ${sample.spans.length}.`;
}

export function takeRounds(options: Options) {
  const { seconds, only, tell, voice, writing, tone, send } = options;
  const now = options.now ?? Date.now;
  const whole = seconds * RATE;
  let timer: NodeJS.Timeout | undefined;
  let round: { wanted: Wanted; pieces: Buffer[]; size: number; from: number } | undefined;
  let bad = 0;
  let last: { id: string; ended: number } | undefined;
  let on = true;

  const needs = () => {
    const wanted = options.wanted();
    if (!only) return needsOf(wanted, options.samples());
    return needsOf([only], options.samples());
  };
  const show = (wanted: Wanted, phase: "ask" | "record", text: string) =>
    send({ t: "sampling", on: true, phase, name: wanted.name, text, seconds });

  /** Goes on once this holds, or the time is up. */
  function when(holds: () => boolean, most: number, then: () => void) {
    const until = now() + most;
    const look = () => {
      if (!on) return;
      if (holds() || now() >= until) then();
      else timer = setTimeout(look, LOOK_MS);
    };
    timer = setTimeout(look, LOOK_MS);
  }

  function finish(text: string) {
    stop(text);
    tell(text);
    options.over();
  }
  function ask(before: string, label?: string) {
    const next = nextOf(needs(), label);
    if (!next)
      return finish(
        `${before} ${only ? `That is enough of the ${only.name} sound.` : "That is everything a model needs. Listen to them on the page, then say train on the samples."}`.trim(),
      );
    const text = askFor(next, seconds);
    show(next, "ask", text);
    tell(`${before} ${text}`.trim());
    when(
      () => !voice(),
      60_000,
      () => {
        tone("begin");
        timer = setTimeout(() => record(next, text), SETTLE_MS);
      },
    );
  }
  function record(wanted: Wanted, text: string) {
    round = { wanted, pieces: [], size: 0, from: now() };
    show(wanted, "record", text);
    timer = setTimeout(done, seconds * 1000 * LATE + 1000);
  }
  function done() {
    if (!round) return;
    clearTimeout(timer);
    const { wanted, pieces, size, from } = round;
    round = undefined;
    const pcm = Buffer.concat(pieces).subarray(0, whole);
    const took = (now() - from) / 1000;
    const missing = Math.max(0, took - Math.min(size, whole) / RATE);
    tone("stop");
    const sample = options.save(wanted, pcm, missing);
    last = { id: sample.id, ended: now() };
    send({ t: "sampled" });
    bad = sample.why ? bad + 1 : 0;
    const got = needs().find((need) => need.label === wanted.label);
    const full =
      !only && !sample.why && got && enough(got) ? ` That is enough ${wanted.name}.` : "";
    if (bad >= BAD_ROUNDS)
      return finish(`${said(sample)} That is ${BAD_ROUNDS} rounds in a row, so I stopped.`);
    // The end of what you said would otherwise talk over the next request.
    when(
      () => !writing(),
      WORDS_MS,
      () => ask(`${said(sample)}${full}`, wanted.label),
    );
  }
  function stop(text: string) {
    if (!on) return;
    on = false;
    round = undefined;
    clearTimeout(timer);
    send({ t: "sampling", on: false, text });
  }

  timer = setTimeout(ask, 0, "");
  return {
    /** The microphone, a piece at a time. */
    audio(pcm: Buffer) {
      if (!round) return;
      round.pieces.push(pcm);
      round.size += pcm.length;
      if (round.size >= whole) done();
    },
    stop,
    /** The round that was still going on at this time, if it is over and kept by now. */
    during: (at: number) => (last && at < last.ended ? last.id : undefined),
  };
}
