// Talking with clicks: words are heard only between one sound and the next, and wait as a draft until you submit them.
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { ClickAct, ToPage } from "../../contract/messages.ts";
import { makeRules } from "./click-rules.ts";
import { config } from "./config.ts";
import { type Heard, openDetector } from "./detector.ts";

const HOLD = 3; // tenths of a second kept back, so a click is cut out before the words reach speech to text
const TAIL = 0.4; // seconds after a sound in which an "almost" is only its end

type Options = {
  send: (m: ToPage) => void;
  /** Sound to write down. */
  speak: (pcm: Buffer) => void;
  /** Whether words are still being written down. */
  busy: () => boolean;
  act: { start(): void; submit(text: string): void; next(): void; previous(): void };
  /** Words that were waiting when the page went away. */
  draft: string;
  /** How much louder the detector hears the microphone. */
  boost: number;
  /** A sound counted, or was almost clear enough to do something here. */
  counted: (name: string, did?: ClickAct) => void;
  almost: (name: string, prob?: number) => void;
};

export function makeClicks(options: Options) {
  const { send, speak, busy, act, boost, counted, almost } = options;
  const rules = makeRules(config.clicks.sounds, options.draft ? "review" : "idle");
  let lastAt = Number.NEGATIVE_INFINITY;
  let draft = options.draft ? [options.draft] : [];
  let kept: Buffer[] = [];
  let writing = false; // the last words are still being written down
  let submitNext = false; // and go out as soon as they are
  let timer: NodeJS.Timeout | undefined;
  let doubt: NodeJS.Timeout | undefined;

  const show = () => send({ t: "clicks", state: rules.state(), draft: draft.join(" "), writing });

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
    if (name === "next" || name === "previous") return act[name]();
    if (name === "start") {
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
    state: rules.state,
    audio(pcm: Buffer) {
      detector?.hear(pcm, boost);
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
      detector?.close();
    },
  };
}
