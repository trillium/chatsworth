// Spoken notes for whoever works on this page: suggestions, expectations and complaints, one JSON object per line.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { config } from "./config.ts";

const FILE = config.notes;

// A note starts with one of these. The first word decides the kind; the rest is kept exactly as heard.
export const KINDS = [
  {
    type: "suggestion",
    say: ["suggestion", "i suggest", "suggest", "feature request"],
    does: "Saves a feature you would like.",
  },
  {
    type: "expectation",
    say: ["expectation", "i expect", "expect"],
    does: "Saves a rule the system should follow.",
  },
  {
    type: "dissatisfied",
    say: [
      "dissatisfied",
      "unhappy",
      "not happy",
      "annoyed",
      "annoying",
      "frustrated",
      "frustrating",
      "disappointed",
      "disappointing",
      "i don't like",
      "i do not like",
      "i hate",
    ],
    does: "Saves something it did that you don't like. “I'm unhappy” and the like count too.",
  },
];
const LEAD =
  "(?:(?:i'm|i am|im|i feel|that's|that is|this is|it's|my)\\s+)?(?:(?:so|very|really|a|an)\\s+)?";
const words = KINDS.flatMap((k) => k.say.map((say) => ({ type: k.type, say }))).sort(
  (a, b) => b.say.length - a.say.length,
);

export function noteFor(said) {
  const text = said.trim().replace(/[’‘]/g, "'");
  for (const { type, say } of words) {
    const m = text.match(new RegExp(`^${LEAD}${say}\\b[\\s,.:;!-]*`, "i"));
    if (m) return { type, word: say, text: text.slice(m[0].length).trim() };
  }
}

const append = (o) => {
  mkdirSync(dirname(FILE), { recursive: true });
  appendFileSync(FILE, `${JSON.stringify(o)}\n`);
  return o;
};
export const saveNote = (note) =>
  append({ id: randomUUID().slice(0, 8), at: new Date().toISOString(), status: "new", ...note });
export const takeBack = (id) =>
  append({
    id: randomUUID().slice(0, 8),
    at: new Date().toISOString(),
    type: "taken back",
    of: id,
  });

// Every note, oldest first; one that was taken back says so.
export function readNotes() {
  if (!existsSync(FILE)) return [];
  const all = readFileSync(FILE, "utf8")
    .split("\n")
    .filter(Boolean)
    .flatMap((l) => {
      try {
        return [JSON.parse(l)];
      } catch {
        return [];
      }
    });
  const gone = new Set(all.filter((n) => n.type === "taken back").map((n) => n.of));
  return all
    .filter((n) => n.type !== "taken back")
    .map((n) => (gone.has(n.id) ? { ...n, status: "taken back" } : n));
}
