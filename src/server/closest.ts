// Which command words are most like, for when they match none.
import { COMMANDS, plain } from "./commands.ts";
import { talon } from "./talon.ts";

/** How many letters have to change to get from one to the other. */
function apart(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** The nearest command and how near it is: 1 is word for word. */
export function closest(text: string) {
  const said = plain(text);
  const like = (say: string) => {
    const letters = 1 - apart(said, say) / Math.max(said.length, say.length, 1);
    const within = say.includes(" ") && ` ${said} `.includes(` ${say} `);
    return Math.max(letters, within ? 0.8 : 0);
  };
  return [...COMMANDS, ...talon.commands()]
    .flatMap((c) => c.say)
    .map((say) => ({ say, score: Number(like(plain(say)).toFixed(2)) }))
    .reduce((best, one) => (one.score > best.score ? one : best));
}

/** Short words that are nearly a command, and most likely meant as one. */
export const almostCommand = (text: string) =>
  plain(text).split(" ").length <= 6 && closest(text).score >= 0.6;
