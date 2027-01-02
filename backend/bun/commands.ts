// Spoken commands. Matched word for word here, before any model sees them, so the same words always do the same thing.
import type { Command, Show } from "../../contract/messages.ts";
import { config } from "./config.ts";

const OURS: Command[] = [
  {
    id: "next",
    category: "Reading a reply",
    say: ["go next", "next", "next one", "next part", "go forward"],
    does: "Plays the next part of the reply. No model, no new turn.",
  },
  {
    id: "previous",
    category: "Reading a reply",
    say: ["go previous", "previous", "previous one", "previous part", "go back"],
    does: "Plays the part before. No model, no new turn.",
  },
  {
    id: "all",
    category: "Reading a reply",
    say: ["play all", "play off", "play everything", "play the rest", "keep going"],
    does: "Plays every part that is left, without stopping.",
  },
  {
    id: "repeat",
    category: "Reading a reply",
    say: ["repeat last", "repeat that", "repeat the last", "say that again"],
    does: "Plays the same part again, from memory. No model and no new speech.",
  },
  {
    id: "quiet",
    category: "Reading a reply",
    say: ["stop", "stop talking", "be quiet", "quiet"],
    does: "Silences the voice, and drops a reply that is still coming.",
  },
  {
    id: "fresh",
    category: "Who answers",
    say: ["start over", "new chat", "clear chat"],
    does: "Closes the brain's chat and starts an empty one.",
  },
  {
    id: "local",
    category: "Who answers",
    say: ["switch to local", "use local", "use the local model"],
    does: "Puts a local model in the brain's place, with an empty chat.",
  },
  {
    id: "tiny",
    category: "Who answers",
    say: ["switch to tiny", "use tiny", "use the tiny model"],
    does: "Puts the tiny model in the brain's place, with an empty chat.",
  },
  {
    id: "hosted on",
    say: ["hosted on", "turn hosted on", "allow hosted models"],
    does: "Lets a hosted model such as Claude answer, and sends it whatever it is asked, the log included. It stays on until you say hosted off.",
    category: "Who answers",
  },
  {
    id: "hosted off",
    say: ["hosted off", "turn hosted off", "stop hosted models"],
    does: "Ends any chat with a hosted model at once. A local model answers from then on.",
    category: "Who answers",
  },
  {
    id: "claude",
    category: "Who answers",
    say: ["switch to claude", "use claude"],
    does: "Lets Claude answer. From Deterministic, it picks up the chat you left, if there is one.",
  },
  {
    id: "mate",
    category: "Who answers",
    say: [
      "switch to first mate",
      "switch to the first mate",
      "use first mate",
      "use the first mate",
    ],
    does: "Lets your first mate answer, on a call that its app holds.",
  },
  {
    id: "strict",
    category: "Who answers",
    say: [
      "switch to deterministic",
      "go deterministic",
      "deterministic",
      "deterministic mode",
      "commands only",
    ],
    does: "Only these commands do anything. Other words get a tone, and no model hears them. The chat is kept for later.",
  },
  {
    id: "scratch",
    category: "Notes",
    say: ["scratch that", "delete that note", "take that back"],
    does: "Takes back the last note you left in this call.",
  },
  {
    id: "help",
    category: "Help",
    say: ["what can i say", "list commands"],
    does: "Reads out the main commands.",
  },
  {
    id: "timing",
    category: "Help",
    say: ["how fast was that", "how long did that take"],
    does: "Says how long the last reply took. The numbers come from the page, not a model.",
  },
  {
    id: "end",
    category: "The call",
    say: ["end call", "end the call", "hang up"],
    does: "Ends the call.",
  },
];
/** Moves around the page. The page does it, wherever it is open on this call. */
const SHOW: Record<Show, { say: string[]; does: string }> = {
  next: { say: ["next slide", "next slides", "slide forward"], does: "Goes to the next slide." },
  previous: {
    say: ["previous slide", "previous slides", "slide back"],
    does: "Goes to the slide before.",
  },
  out: { say: ["zoom out", "show everything"], does: "Shows every slide at once, on the canvas." },
  in: { say: ["zoom in"], does: "Goes back into the slide you were at, on the canvas." },
  flow: { say: ["show flow", "show the reply"], does: "Shows the reply." },
  steps: {
    say: ["show steps", "show the steps"],
    does: "Shows the steps of the reply as a graph.",
  },
  map: { say: ["show map", "show the map"], does: "Shows the live map of the voice system." },
  sounds: { say: ["show sounds"], does: "Shows Sounds." },
  voice: { say: ["show voice"], does: "Shows Voice." },
  mind: { say: ["show brain", "show the brain"], does: "Shows Brain." },
  files: { say: ["show files"], does: "Shows Files." },
  setup: { say: ["show setup", "show settings"], does: "Shows Setup." },
};
const SHOWS = Object.entries(SHOW).map(
  ([id, c]): Command => ({ id: `show ${id}`, category: "Moving around", ...c }),
);
/** Where one of these commands goes. */
export const showFor = (id: string) => (id.startsWith("show ") ? (id.slice(5) as Show) : undefined);
// For a list that one of your programs gave.
const LISTS: Command[] = [
  {
    id: "more",
    say: ["tell me more", "more about that", "open it", "read it"],
    does: "Reads the text of the item you are at. It works while a list is being read.",
    category: "Lists",
    needs: "list",
  },
  {
    id: "back",
    say: ["back to the list", "go back to the list"],
    does: "Goes back to the list, where you left it.",
    category: "Lists",
    needs: "list",
  },
];
const YOURS = config.tools.map(
  ({ say, does }, i): Command => ({ id: `tool ${i}`, say, does, category: "Yours" }),
);
const withYours = (command: Command): Command => ({
  ...command,
  say: [...command.say, ...(config.alsoSay[command.id] ?? [])],
});
const hasList = config.tools.some((tool) => tool.reads === "list");
export const COMMANDS: Command[] = [
  ...[...OURS, ...SHOWS, ...(hasList ? LISTS : [])].map(withYours),
  ...YOURS,
];
/** Words as commands are compared: lower case, no marks, no "please". */
export const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\b(please)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
// The page's own commands go last, so that none of yours takes their place.
const table = new Map(
  COMMANDS.toReversed().flatMap((c) => c.say.map((s) => [plain(s), c] as const)),
);
export const commandFor = (text: string) => table.get(plain(text));
