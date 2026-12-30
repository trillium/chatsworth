// Spoken notes for whoever works on this page: suggestions, expectations and complaints, one JSON object per line.

import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Note, NoteKind, NoteList } from "../../contract/messages.ts";
import { config } from "./config.ts";

const FILE = config.notes;

// A note starts with one of these. The first word decides the kind; the rest is kept exactly as heard.
export const KINDS: NoteList["kinds"] = [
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

export type NoteStart = { type: NoteKind; word: string; text: string };
export function noteFor(said: string): NoteStart | undefined {
  const text = said.trim().replace(/[’‘]/g, "'");
  for (const { type, say } of words) {
    const m = text.match(new RegExp(`^${LEAD}${say}\\b[\\s,.:;!-]*`, "i"));
    if (m) return { type, word: say, text: text.slice(m[0].length).trim() };
  }
}

type TakenBack = { id: string; at: string; type: "taken back"; of: string };

const append = <T>(o: T): T => {
  mkdirSync(dirname(FILE), { recursive: true });
  appendFileSync(FILE, `${JSON.stringify(o)}\n`);
  return o;
};
export const saveNote = (note: Omit<Note, "id" | "at" | "status">) =>
  append<Note>({
    id: randomUUID().slice(0, 8),
    at: new Date().toISOString(),
    status: "new",
    ...note,
  });
export const takeBack = (id: string) =>
  append<TakenBack>({
    id: randomUUID().slice(0, 8),
    at: new Date().toISOString(),
    type: "taken back",
    of: id,
  });

// Every note, oldest first; one that was taken back says so.
export function readNotes(): Note[] {
  if (!existsSync(FILE)) return [];
  const all: (Note | TakenBack)[] = readFileSync(FILE, "utf8")
    .split("\n")
    .filter(Boolean)
    .flatMap((l) => {
      try {
        return [JSON.parse(l)];
      } catch {
        return [];
      }
    });
  const gone = new Set(all.flatMap((n) => (n.type === "taken back" ? [n.of] : [])));
  return all
    .filter((n) => n.type !== "taken back")
    .map((n) => (gone.has(n.id) ? { ...n, status: "taken back" } : n));
}
