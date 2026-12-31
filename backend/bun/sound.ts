// Sound for a call that another app holds: the page's tones as sound, and everything sent just before it is due.
// All of it is 24 kHz, 16-bit, mono.
import { PARTIALS, TONES, type Tone } from "../../contract/tones.ts";

const RATE = 24_000;
const PER_MS = (RATE * 2) / 1000; // bytes
const LOUD = 0.25;
const STEP = 0.14; // seconds from one note to the next
const NOTE = 0.13; // how long each lasts
const RISE = 0.015;

const FULL = PARTIALS.reduce((sum, loud) => sum + loud, 0);
const shape = (turn: number) =>
  PARTIALS.reduce((sum, loud, i) => sum + loud * Math.sin(2 * Math.PI * (i + 1) * turn), 0) / FULL;
const clamp = (sample: number) => Math.max(-32768, Math.min(32767, Math.round(sample)));

/** The tone as the page plays it, for an app that plays only what it is sent. */
export function toneSound(kind: Tone): Buffer {
  const pitches = TONES[kind];
  const pcm = Buffer.alloc(Math.round(pitches.length * STEP * RATE) * 2);
  for (const [i, pitch] of pitches.entries()) {
    const from = Math.round(i * STEP * RATE);
    for (let n = 0; n < NOTE * RATE; n++) {
      const t = n / RATE;
      const loud = LOUD * (t < RISE ? t / RISE : (NOTE - t) / (NOTE - RISE));
      pcm.writeInt16LE(clamp(loud * shape(pitch * t) * 32767), (from + n) * 2);
    }
  }
  return pcm;
}

const AHEAD = 300; // ms
const LAG = 400; // ms an app may still be playing after the last of the sound is due
const PIECE = 4800; // bytes in a tenth of a second

/** Sends a moment ahead instead of all at once, so a tone can be mixed in and a cut leaves little behind. */
export function makeSound(out: (pcm: Buffer) => void) {
  let waiting: Buffer[] = [];
  let tones: Buffer[] = [];
  let until = 0; // when the app will have played what it was sent
  let timer: NodeJS.Timeout | undefined;
  let done: (() => void) | undefined; // once all of it has been heard
  let last: NodeJS.Timeout | undefined;

  function take() {
    const voice = Buffer.concat(waiting);
    const size = Math.min(PIECE, Math.max(voice.length, ...tones.map((tone) => tone.length)));
    const piece = Buffer.alloc(size);
    voice.copy(piece, 0, 0, size);
    for (const tone of tones)
      for (let i = 0; i + 1 < Math.min(size, tone.length); i += 2)
        piece.writeInt16LE(clamp(piece.readInt16LE(i) + tone.readInt16LE(i)), i);
    waiting = voice.length > size ? [voice.subarray(size)] : [];
    tones = tones.map((tone) => tone.subarray(size)).filter((tone) => tone.length);
    return piece;
  }
  function run() {
    const now = Date.now(); // read once: time that passes while this sends must not add a piece
    until = Math.max(until, now);
    while (until < now + AHEAD && (waiting.length || tones.length)) {
      const piece = take();
      until += piece.length / PER_MS;
      out(piece);
    }
    if (waiting.length || tones.length) {
      timer ??= setInterval(run, 40);
      return;
    }
    stop();
    if (!done) return;
    last = setTimeout(done, Math.max(0, until - Date.now()) + LAG);
    done = undefined;
  }
  function stop() {
    clearInterval(timer);
    timer = undefined;
  }

  return {
    add(pcm: Buffer) {
      waiting.push(pcm);
      run();
    },
    tone(kind: Tone) {
      tones.push(toneSound(kind));
      run();
    },
    /** A tone that follows what the voice has still to say, and is dropped with it. */
    after(kind: Tone) {
      waiting.push(toneSound(kind));
      run();
    },
    /** Calls `then` when the app has had time to play everything. */
    drained(then: () => void) {
      done = then;
      run();
    },
    /** Drops what the voice had still to say. */
    cut() {
      waiting = [];
      until = 0;
    },
    close() {
      stop();
      clearTimeout(last);
      done = undefined;
      waiting = tones = [];
    },
  };
}
