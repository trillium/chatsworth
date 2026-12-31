// How far apart two words or phrases are, for a command that was almost said and for a search of the log.

/** How many letters have to change to get from one to the other. */
export function apart(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

const SHORT = 5; // letters below which a word has to match as it is, or as the start of the other
const ENDING = 3; // letters one word may go on after the other ends: "cow" and "cows", "plan" and "planned"

/** How alike two single words are, from 0 to 1. A short word is never taken for another short one. */
export function alike(a: string, b: string) {
  if (a === b) return 1;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length >= 3 && long.startsWith(short) && long.length - short.length <= ENDING)
    return 0.9;
  return short.length < SHORT ? 0 : 1 - apart(a, b) / long.length;
}
