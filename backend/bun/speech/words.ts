/**
 * What a local call does with words: whether a transcript is something the
 * person said, or noise or the voice heard back through the speaker, and how a
 * reply is cut up to be said. These are facts about sound, never a reading of
 * what the person meant.
 *
 * From Infinitary, MIT, © 2026 Infinitary Labs, Inc. `meaningful` and `isEcho`
 * are ported from pi-roam-voice (`voice/interruption.ts`), MIT, © 2026 Mario
 * Zechner: `NOTICE.md`.
 */

/** Hesitation and backchannel sounds, as Parakeet writes them for noise or breath. */
const FILLERS = new Set(
  "uh uhm um umm hm hmm mm mmm mhm mm-hmm uh-huh ah oh eh er erm huh ha".split(" "),
);

const wordsOf = (text: string): string[] =>
  (text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).filter(
    (word) => !FILLERS.has(word),
  );

/** Whether a transcript holds a real word: no filler, and longer than a letter unless it is a number. */
export function meaningful(text: string): boolean {
  return wordsOf(text).some((word) => word.length > 1 || /\p{N}/u.test(word));
}

/** How long after the voice stopped what the microphone heard may still be it. */
export const ECHO_TAIL_MS = 3_000;

/** The share of an utterance's words the voice said that makes it the voice heard back. */
const ECHO_SHARE = 0.7;

/** A word as compared for echoes: no possessive, no plural `s`. */
const stem = (word: string): string => word.replace(/['’]s$/, "").replace(/(?<=\p{L}{3})s$/u, "");

/**
 * Whether `text` is the voice heard back: three words or more, most of them
 * words the voice said, in the order it said them. Shorter replies ("yes",
 * "no, stop") are the person's, even when the voice used them, and so is a
 * sentence made of the voice's words in another order.
 */
export function isEcho(text: string, said: readonly string[]): boolean {
  const words = wordsOf(text).map(stem);
  if (words.length < 3) return false;
  const voice = said.flatMap(wordsOf).map(stem);
  const need = Math.ceil(words.length * ECHO_SHARE);
  const span = Math.ceil(words.length * 1.5); // room for words the recognizer missed
  return voice.some((_, from) => inOrder(words, voice.slice(from, from + span)) >= need);
}

/** How many of `words` are found in `voice`, one after another. */
function inOrder(words: readonly string[], voice: readonly string[]): number {
  const most = words.map(() => new Array<number>(voice.length).fill(0));
  const at = (i: number, j: number) => (i < 0 || j < 0 ? 0 : (most[i]?.[j] ?? 0));
  for (const [i, word] of words.entries())
    for (const [j, other] of voice.entries()) {
      // A compound the recognizer split ("sub agent" for "subagent").
      const joined = i > 0 && stem(`${words[i - 1]}${word}`) === other ? at(i - 2, j - 1) + 2 : 0;
      const same = word === other ? at(i - 1, j - 1) + 1 : 0;
      const row = most[i];
      if (row) row[j] = Math.max(at(i - 1, j), at(i, j - 1), same, joined);
    }
  return at(words.length - 1, voice.length - 1);
}

/** The longest piece asked for at once; the server takes 2,000 characters. */
const PIECE = 400;

/** A reply as words to say: no Markdown marks or addresses, a sentence at a time. */
export function spokenSentences(reply: string): string[] {
  const plain = reply
    .replace(/```[\s\S]*?```/g, " (code, in our conversation) ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "a link")
    .replace(/^\s*(?:#{1,6}|[-*+]|\d+\.|>)\s+/gm, "")
    .replace(/[*`~]|(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, "");
  const sentences: string[] = [];
  for (const line of plain.split(/\n+/))
    for (const sentence of line.match(/.+?(?:[.!?…]+(?=\s|$)|$)/g) ?? []) {
      let rest = sentence.trim();
      while (rest.length > PIECE) {
        const space = rest.lastIndexOf(" ", PIECE);
        const cut = space > 0 ? space : PIECE;
        sentences.push(rest.slice(0, cut).trim());
        rest = rest.slice(cut).trim();
      }
      if (/[\p{L}\p{N}]/u.test(rest)) sentences.push(rest);
    }
  return sentences;
}

/**
 * Turns 16-bit mono PCM at `from` Hz into `to` Hz, piece by piece, each sample
 * the mean of the stretch it stands for. One per utterance.
 */
export function downsampler(from: number, to: number): (pcm: Buffer) => Buffer {
  const step = from / to;
  let held: number[] = [];
  /** Where the next output sample's stretch starts, in `held`. */
  let at = 0;
  return (pcm) => {
    for (let i = 0; i + 1 < pcm.length; i += 2) held.push(pcm.readInt16LE(i));
    const out: number[] = [];
    while (at + step <= held.length + 1e-6) {
      let sum = 0;
      for (let i = Math.floor(at); i < at + step; i++)
        sum += (held[i] ?? 0) * (Math.min(i + 1, at + step) - Math.max(i, at));
      out.push(Math.max(-32_768, Math.min(32_767, Math.round(sum / step))));
      at += step;
    }
    const used = Math.floor(at);
    held = held.slice(used);
    at -= used;
    const bytes = Buffer.alloc(out.length * 2);
    for (const [index, sample] of out.entries()) bytes.writeInt16LE(sample, index * 2);
    return bytes;
  };
}
