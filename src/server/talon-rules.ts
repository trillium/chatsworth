// How Talon writes a command's words, and whether what was heard is one of those ways of saying it.
import { plain } from "./commands.ts";
import { config } from "./config.ts";

const ONES =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " ",
  );
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");

/** Words to compare: numbers as digits, so "one" and "1" or "twenty five" and "25" are the same. */
export function digits(text: string) {
  const out: string[] = [];
  let tens: number | undefined; // the last word was a bare "twenty", "thirty"...
  for (const word of plain(text).split(" ")) {
    const ten = TENS.indexOf(word);
    const one = ONES.indexOf(word);
    if (tens && one > 0 && one < 10) out[out.length - 1] = String(tens + one);
    else if (ten >= 0) out.push(String((ten + 2) * 10));
    else out.push(one >= 0 ? String(one) : (config.talon.spelled[word] ?? word));
    tens = ten >= 0 ? (ten + 2) * 10 : undefined;
  }
  return out.join(" ");
}

/** The captures that stand for a number. In a way of saying a rule, "#" is where it goes. */
export const NUMBERS = new Set(["number_small", "number"]);
const MOST = 200; // ways of saying one rule before it is left out

/** Every way of saying a rule of words, [maybe], (this | that) and <number_small>. Else undefined. */
export function ways(rule: string): string[] | undefined {
  const tokens = rule.replace(/^\^|\$$/g, "").match(/<[a-z0-9_.]+>|[a-z0-9']+|\S/gi) ?? [];
  let i = 0;
  let bad = false;
  const either = (): string[] => {
    let all = sequence();
    while (tokens[i] === "|") {
      i++;
      all = all.concat(sequence());
    }
    return all;
  };
  const one = (token: string): string[] => {
    if (token === "(" || token === "[") {
      const inside = either();
      if (tokens[i++] !== (token === "(" ? ")" : "]")) bad = true;
      return token === "[" ? ["", ...inside] : inside;
    }
    if (token.startsWith("<") && NUMBERS.has(token.slice(1, -1))) return ["#"];
    if (/^[a-z0-9']+$/i.test(token)) return [token];
    bad = true;
    return [""];
  };
  const sequence = () => {
    let all = [""];
    while (i < tokens.length && !["|", ")", "]"].includes(tokens[i] ?? "")) {
      const next = one(tokens[i++] ?? "");
      all = all.flatMap((a) => next.map((b) => `${a} ${b}`.trim()));
      if (all.length > MOST) {
        bad = true;
        all = all.slice(0, 1);
      }
    }
    return all;
  };
  const all = either();
  return bad || i < tokens.length || all.some((way) => !way) ? undefined : [...new Set(all)];
}

/** A way of saying a rule, in the form heard words take. */
export const keyOf = (way: string) =>
  way
    .split("#")
    .map((part) => (part.trim() ? digits(part) : ""))
    .join(" # ")
    .trim();

/** Whether these digits are this way of saying it. The number is what stood at "#". */
export function fits(said: string, key: string): { number?: number } | undefined {
  const [before = "", after] = key.split("#");
  if (after === undefined) return said === key ? {} : undefined;
  if (!said.startsWith(before) || !said.endsWith(after)) return undefined;
  const middle = said.slice(before.length, said.length - after.length);
  return /^\d{1,2}$/.test(middle) ? { number: Number(middle) } : undefined; // 0 to 99, as Talon has it
}
