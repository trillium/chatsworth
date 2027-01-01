// The words that start, stop, play and train samples. Matched word for word, before any model sees them.
import type { Command } from "../../../contract/messages.ts";
import { config } from "../config.ts";

const all: Command[] = [
  {
    id: "samples start",
    category: "Sounds",
    say: ["take samples", "start sampling", "sample mode", "sampling mode"],
    does: "Asks for one sound or background after another, a short round each, until a model could learn from them.",
  },
  {
    id: "samples one",
    category: "Sounds",
    say: ["sample the <name> sound"],
    does: "Asks for that sound alone, such as “sample the pop sound”. A new name begins a new sound.",
  },
  {
    id: "samples stop",
    category: "Sounds",
    say: ["stop sampling", "stop the samples", "end sampling"],
    does: "Ends the rounds. What came through is kept, and the next time goes on from there.",
  },
  {
    id: "samples play",
    category: "Sounds",
    say: ["play that sample", "play the sample", "play the last sample"],
    does: "Plays the last round back, as it reached the server.",
  },
  {
    id: "samples drop",
    category: "Sounds",
    say: ["drop that sample", "drop the sample", "drop the last sample"],
    does: "Leaves the last round out of training.",
  },
  {
    id: "samples status",
    category: "Sounds",
    say: ["how are the samples", "sample status"],
    does: "Says what each sound still needs, and how a training goes.",
  },
  {
    id: "samples train",
    category: "Sounds",
    say: ["train on the samples", "train on my samples", "train the sound model"],
    does: "Sends the rounds you kept to your trainer, which makes a model of them.",
  },
];
export const SAMPLES: Command[] = all.map((command) => ({
  ...command,
  say: [...command.say, ...(config.alsoSay[command.id] ?? [])],
}));

export type SampleCommand = Command & { name?: string };

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** The sample command these words are, if they are one. */
export function samplesFor(text: string): SampleCommand | undefined {
  const said = plain(text);
  const known = SAMPLES.find((command) => command.say.some((say) => plain(say) === said));
  if (known) return known;
  const name = said.match(/^sample (?:(?:the|a|my) )?(.+?) sounds?$/)?.[1];
  const one = SAMPLES.find((command) => command.id === "samples one");
  return name && one ? { ...one, name } : undefined;
}
/** Whether these words end the rounds, also at the end of a longer sentence: a round of talking is all words. */
export const endsSampling = (text: string) =>
  /\b(stop|end) (the )?(sampling|samples)$/.test(plain(text));
