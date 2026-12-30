import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { config } from "../src/server/config.ts";

const file = join(mkdtempSync(join(tmpdir(), "chatsworth-")), "deep", "notes.jsonl");
config.notes = file; // before the notes are first used
const { noteFor, readNotes, saveNote, takeBack } = await import("../src/server/notes.ts");

test("the first word decides the kind, and the rest is the note", () => {
  expect(noteFor("Suggestion: larger buttons")).toMatchObject({
    type: "suggestion",
    text: "larger buttons",
  });
  expect(noteFor("I'm unhappy with the voice")?.type).toBe("dissatisfied");
  expect(noteFor("What is a good name for a cat?")).toBeUndefined();
});

test("a note is one line, and taking it back adds another", () => {
  expect(existsSync(file)).toBe(false);
  expect(readNotes()).toEqual([]);
  const note = saveNote({ type: "suggestion", word: "suggestion", text: "a", said: "b" });
  expect(readNotes()).toMatchObject([{ id: note.id, text: "a", status: "new" }]);
  takeBack(note.id);
  expect(readNotes()).toMatchObject([{ id: note.id, status: "taken back" }]);
  expect(readFileSync(file, "utf8").trim().split("\n").length).toBe(2);
});
