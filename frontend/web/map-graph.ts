// The Map view's picture, as the Mermaid text that draws it: the pieces of the voice system and the lines between them.
// To change the picture, change the words here. The order of the lines matters, since Mermaid places boxes by it.
import type { Connected } from "../../contract/messages.ts";

/** The brains, strongest first. They all get a box of the same size. A model goes by the first match of its name. */
export const LADDER = [
  { id: "top", name: "Opus or Fable", models: /opus|fable/i },
  { id: "sonnet", name: "Sonnet", models: /sonnet/i },
  { id: "haiku", name: "Haiku", models: /haiku/i },
  { id: "local", name: "Local model" },
] as const;
export type Rung = (typeof LADDER)[number]["id"];

const PARTS = {
  mic: "Mic",
  out: "Audio out",
  sound: "Sound model<br/>(language)",
  tts: "Text to speech",
  actions: "Deterministic<br/>actions",
  matcher: "Deterministic<br/>matcher",
  agent: "Agent",
  noise: "Noise model<br/>(actions)",
};
export type Piece = keyof typeof PARTS | Rung;
export const PIECES = [...Object.keys(PARTS), ...LADDER.map((rung) => rung.id)] as Piece[];

/** Which box a connected model belongs to. A hosted model with a name of its own counts as a strong one. */
export const rungOf = ({ brain, model }: Pick<Connected, "brain" | "model">): Rung =>
  brain === "claude"
    ? (LADDER.find((rung) => "models" in rung && rung.models.test(model))?.id ?? "top")
    : "local";

// Every box holds the same three lines, so that all are the same size. The page writes over the dotted ones.
const WIDE = Array(17).fill("·").join(" ");
const box = (id: string, name: string) => {
  const lines = name.split("<br/>");
  return `${id}["${[...lines, ...(lines.length < 2 ? ["·"] : []), WIDE].join("<br/>")}"]`;
};

export const SOURCE = `flowchart TB
noise ~~~ actions
actions ~~~ top
local ~~~ out
top --- agent
agent --- local
agent --- haiku
sonnet --- agent
subgraph brains[" "]
${LADDER.map((rung) => box(rung.id, rung.name)).join("\n")}
${LADDER.map((rung) => rung.id).join(" ~~~ ")}
end
sound --> matcher
noise --> out
matcher --> agent
mic --> sound
matcher --> actions
mic --> noise
tts --> out
agent --> tts
actions --> out
${Object.entries(PARTS)
  .map(([id, name]) => box(id, name))
  .join("\n")}`;
