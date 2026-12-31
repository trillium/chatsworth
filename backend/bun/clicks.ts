// Sounds from your mouth. They move between the parts of a reply. Talking with clicks, words are also heard only
// between one sound and the next, and wait as a draft until you submit them.
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { ClickAct, ToPage } from "../../contract/messages.ts";
import { makeRules, PAIR } from "./click-rules.ts";
import { config } from "./config.ts";
import { type Heard, openDetector } from "./detector.ts";

const HOLD = 3; // tenths of a second kept back, so a click is cut out before the words reach speech to text
const TAIL = 0.4; // seconds after a sound in which an "almost" is only its end

type Options = {
  send: (m: ToPage) => void;
  /** Whether words wait for a start sound. If not, they are heard all the time and sounds only move about. */
  dictates: boolean;
  /** Sound to write down. */
  speak: (pcm: Buffer) => void;
  /** Whether words are still being written down. */
  busy: () => boolean;
  act: {
    start(): void;
    submit(text: string): void;
    next(): void;
    previous(): void;
    repeat(): void;
  };
  /** Words that were waiting when the page went away. */
  draft: string;
  /** How much louder the detector hears the microphone. */
  boost: number;
  /** A sound counted, or was almost clear enough to do something here. */
  counted: (name: string, did?: ClickAct) => void;
  almost: (name: string, prob?: number) => void;
};

export function makeClicks(options: Options) {
  const { send, speak, busy, act, boost, counted, almost, dictates } = options;
  const from = dictates && options.draft ? "review" : "idle";
  const rules = makeRules(config.clicks.sounds, from, dictates);
  let lastAt = Number.NEGATIVE_INFINITY;
  let draft = options.draft ? [options.draft] : [];
  let kept: Buffer[] = [];
  let writing = false; // the last words are still being written down
  let submitNext = false; // and go out as soon as they are
  let timer: NodeJS.Timeout | undefined;
  let doubt: NodeJS.Timeout | undefined;
  let back: NodeJS.Timeout | undefined; // going back waits, since a second sound may follow

  const show = () => {
    if (dictates) send({ t: "clicks", state: rules.state(), draft: draft.join(" "), writing });
  };

  function submit() {
    submitNext = writing;
    if (writing) return show();
    const text = draft.join(" ").trim();
    draft = [];
    show();
    if (text) act.submit(text);
  }
  function written() {
    clearTimeout(timer);
    writing = false;
    show();
    if (submitNext) submit();
  }
  function awaitWords() {
    writing = true;
    clearTimeout(timer);
    const from = Date.now();
    const check = () => {
      if (busy() && Date.now() - from < 8000) timer = setTimeout(check, 200);
      else written();
    };
    timer = setTimeout(check, 900);
  }

  function run(name: ClickAct) {
    kept = kept.map((pcm) => Buffer.alloc(pcm.length)); // the click itself is never written down
    if (name === "next" || name === "repeat") return act[name]();
    if (name === "previous") {
      clearTimeout(back);
      if (dictates) back = setTimeout(act.previous, PAIR * 1000 + 100);
      else act.previous();
      return;
    }
    if (name === "start") {
      clearTimeout(back); // it was the first of the pair, and not a step back
      submitNext = false;
      act.start(); // first, since it silences what is playing
    }
    send({ t: "tone", kind: name });
    if (name === "submit") return submit();
    if (name === "stop") awaitWords();
    show();
  }

  function heard({ t, sound, near, power, prob }: Heard) {
    const name = sound ?? near;
    if (!name || !Object.values(config.clicks.sounds).flat().includes(name)) return;
    const did = sound ? rules.hear(sound, t) : undefined;
    if (sound) lastAt = t;
    else if (t - lastAt < TAIL || !rules.matters(name)) return;
    const line = { at: new Date().toISOString(), t, sound, near, power, prob, did };
    mkdirSync(dirname(config.sounds), { recursive: true });
    appendFileSync(config.sounds, `${JSON.stringify(line)}\n`); // for tuning
    send({ t: "noise", name, near: !sound, power, prob, did });
    if (sound) counted(name, did);
    else almost(name, prob);
    if (did) run(did);
  }
  // An "almost" waits a moment, since the sound itself often follows.
  function listen(one: Heard) {
    clearTimeout(doubt);
    if (one.sound) heard(one);
    else doubt = setTimeout(heard, 350, one);
  }
  const lost = () =>
    send({ t: "note", kind: "error", text: "The click detector isn't running. Use the buttons." });

  const detector = openDetector(listen, lost);
  show();

  return {
    dictates,
    state: rules.state,
    audio(pcm: Buffer) {
      detector?.hear(pcm, boost);
      // Hands-free, your words go on untouched and undelayed, since a detector can take a word for a sound.
      if (!dictates) return speak(pcm);
      kept.push(rules.state() === "dictating" ? pcm : Buffer.alloc(pcm.length));
      for (const ready of kept.splice(0, Math.max(0, kept.length - HOLD))) speak(ready);
    },
    /** Words that were written down. "Scratch that" drops the ones before. */
    words(text: string) {
      if (/^scratch that\W*$/i.test(text)) draft.pop();
      else draft.push(text);
      if (writing && !busy()) written();
      else show();
    },
    edit(text: string) {
      draft = text.trim() ? [text.trim()] : [];
    },
    press(name: ClickAct | "clear") {
      if (name === "clear") {
        draft = [];
        submitNext = false;
        rules.reset();
        return show();
      }
      const did = rules.press(name);
      if (did) run(did);
    },
    close() {
      clearTimeout(timer);
      clearTimeout(doubt);
      clearTimeout(back);
      detector?.close();
    },
  };
}
