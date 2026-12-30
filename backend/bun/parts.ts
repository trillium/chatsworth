// A reply in parts: the voice reads one, then waits for "go next".
import { spokenSentences } from "./speech/words.ts";

/** A brain that is told to puts this between the parts of its reply. */
export const BREAK = "%#%#";
const LONG = 220; // letters after which a part takes no second sentence

const ends = (sentence: string) => /[.!?…:]["')\]]*$/.test(sentence);

/** The parts of a whole reply. One without the marks gets two sentences or so in each. */
export function inParts(reply: string): string[] {
  if (reply.includes(BREAK))
    return reply
      .split(BREAK)
      .map((part) => part.trim())
      .filter(Boolean);
  const parts: string[] = [];
  let open = false; // whether the last part takes one more sentence
  for (const words of spokenSentences(reply)) {
    const sentence = ends(words) ? words : `${words}.`;
    if (open) parts[parts.length - 1] += ` ${sentence}`;
    else parts.push(sentence);
    open = !open && sentence.length < LONG;
  }
  return parts;
}
