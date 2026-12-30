// Spoken commands. Matched word for word here, before any model sees them, so the same words always do the same thing.
export const COMMANDS = [
  {
    id: "repeat",
    say: ["repeat last", "repeat that", "repeat the last", "say that again"],
    does: "Plays the last reply's sound again. No model and no new speech.",
  },
  {
    id: "quiet",
    say: ["stop", "stop talking", "be quiet", "quiet"],
    does: "Silences the voice, and drops a reply that is still coming.",
  },
  {
    id: "fresh",
    say: ["start over", "new chat", "clear chat"],
    does: "Closes the brain's chat and starts an empty one.",
  },
  {
    id: "local",
    say: ["switch to local", "use local", "use the local model"],
    does: "Puts a local model in the brain's place, with an empty chat.",
  },
  {
    id: "claude",
    say: ["switch to claude", "use claude"],
    does: "Puts Claude in the brain's place, with an empty chat.",
  },
  {
    id: "timing",
    say: ["how fast was that", "how long did that take"],
    does: "Says how long the last reply took. The numbers come from the page, not a model.",
  },
  { id: "end", say: ["end call", "end the call", "hang up"], does: "Ends the call." },
];
const plain = (text) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\b(please)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const table = new Map(COMMANDS.flatMap((c) => c.say.map((s) => [s, c])));
export const commandFor = (text) => table.get(plain(text));
