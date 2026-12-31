// The running log: what you said in every call and what was answered, one JSON object per line.
// It stays on this computer. A command reads from it, and a model sees a piece of it only when you ask for that.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { plain } from "./commands.ts";
import { config } from "./config.ts";
import { alike } from "./letters.ts";

/** A function that a model called while it answered. `by` is the model, where two share the work. */
export type Called = { name: string; args: unknown; ok: boolean; by?: string };

export type LogLine = {
  at: string;
  /** The call it was said in, and which thing said in that call it belongs to. */
  call: string;
  u: number;
  who: "you" | "voice";
  text: string;
  /** For your words, what came of them. Only "talk" and "note" count as conversation. */
  kind?: "talk" | "note" | "command" | "missed";
  /** For an answer: who gave it, and the functions it called on the way. */
  by?: string;
  called?: Called[];
};

/** One thing you said that counts as conversation, with what was answered. */
export type Turn = { you: LogLine; answers: LogLine[] };
/** A turn that a search found, with the line that fits best and how well it fits: 1 is word for word. */
export type Hit = { turn: Turn; line: LogLine; score: number };

const NEAR = 0.75; // how alike a word has to be to count as found
const ENOUGH = 0.7; // how much of what was asked for has to be found
const APART = 0.9; // the most that words score when they are all there, but not side by side

export function logLine(line: Omit<LogLine, "at">): LogLine {
  const whole = { at: new Date().toISOString(), ...line };
  mkdirSync(dirname(config.log), { recursive: true });
  appendFileSync(config.log, `${JSON.stringify(whole)}\n`);
  return whole;
}

/** Every line, oldest first. A line that is not whole is passed over. */
export function readLog(): LogLine[] {
  if (!existsSync(config.log)) return [];
  return readFileSync(config.log, "utf8")
    .split("\n")
    .filter(Boolean)
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as LogLine];
      } catch {
        return [];
      }
    });
}

/** The conversation, oldest first. Commands and words that matched nothing are left out. */
export function turns(lines = readLog()): Turn[] {
  const all = new Map<string, Turn>();
  for (const line of lines) {
    const key = `${line.call} ${line.u}`;
    if (line.who === "voice") all.get(key)?.answers.push(line);
    else if (line.kind === "talk" || line.kind === "note") all.set(key, { you: line, answers: [] });
  }
  return [...all.values()];
}

export const lastTurns = (n: number) => (n > 0 ? turns().slice(-n) : []);

// How much of the wanted words these words hold. Two words written as one, or one as two, count as found.
function fit(wanted: string[], text: string) {
  const words = plain(text).split(" ").filter(Boolean);
  if (!wanted.length || !words.length) return 0;
  if (` ${words.join(" ")} `.includes(` ${wanted.join(" ")} `)) return 1;
  const joined = wanted.join("");
  for (let i = 0; i < words.length; i++)
    for (let j = i, run = ""; j < words.length && run.length < joined.length; j++) {
      run += words[j];
      if (run === joined) return 0.95;
    }
  const found = wanted
    .map((want) => Math.max(...words.map((word) => alike(want, word))))
    .filter((score) => score >= NEAR);
  return Math.min(found.reduce((sum, score) => sum + score, 0) / wanted.length, APART);
}

/** The turns that are most like these words, the best first and then the newest. */
export function searchLog(words: string, most = 8): Hit[] {
  const wanted = plain(words).split(" ").filter(Boolean);
  return turns()
    .map((turn, i) => {
      const [best] = [turn.you, ...turn.answers]
        .map((line) => ({ line, score: fit(wanted, line.text) }))
        .sort((a, b) => b.score - a.score);
      return { turn, i, ...best };
    })
    .filter((hit) => hit.score >= ENOUGH)
    .sort((a, b) => b.score - a.score || b.i - a.i)
    .slice(0, most)
    .map(({ turn, line, score }) => ({ turn, line, score: Number(score.toFixed(2)) }));
}

/** The day a line was said, as it is read out. */
export const dayOf = (line: LogLine) =>
  new Date(line.at).toLocaleDateString("en-US", { month: "long", day: "numeric" });

/** Turns as text for a model to read, oldest first. */
export const written = (some: Turn[]) =>
  some
    .map(({ you, answers }) =>
      [
        `On ${dayOf(you)}, the person said: ${you.text}`,
        ...answers.map((answer) => `The answer was: ${answer.text}`),
      ].join("\n"),
    )
    .join("\n\n");
