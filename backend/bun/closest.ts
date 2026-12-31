// Which command words are most like, for when they match none.
import { AGENT } from "./agent.ts";
import { COMMANDS, plain } from "./commands.ts";
import { apart } from "./letters.ts";
import { SAMPLES } from "./samples/words.ts";
import { talon } from "./talon.ts";

/** The nearest command and how near it is: 1 is word for word. */
export function closest(text: string) {
  const said = plain(text);
  const like = (say: string) => {
    const letters = 1 - apart(said, say) / Math.max(said.length, say.length, 1);
    const within = say.includes(" ") && ` ${said} `.includes(` ${say} `);
    return Math.max(letters, within ? 0.8 : 0);
  };
  return [...COMMANDS, ...AGENT, ...SAMPLES, ...talon.commands()]
    .flatMap((c) => c.say)
    .map((say) => ({ say, score: Number(like(plain(say)).toFixed(2)) }))
    .reduce((best, one) => (one.score > best.score ? one : best));
}

/** Short words that are nearly a command, and most likely meant as one. */
export const almostCommand = (text: string) =>
  plain(text).split(" ").length <= 6 && closest(text).score >= 0.6;
