// Talking with clicks, on the page: where you are, the draft, and buttons that do what the sounds do.
import type { ClickSetup, ClickState, Sounds, ToPage, ToServer } from "../shared/messages.ts";
import { $, el } from "./dom.ts";

const box = $("clicks");
const draft = $<HTMLTextAreaElement>("c-draft");
const button = (name: string) => $<HTMLButtonElement>(`c-${name}`);
const NAMES: Record<ClickState, string> = {
  idle: "Idle",
  dictating: "Listening",
  review: "Draft",
};
const HINTS: Record<ClickState, string> = {
  idle: "Press Start to talk.",
  dictating: "Press Stop when you are done.",
  review: "Submit it, add to it, or edit it here.",
};

const plain = (name: string) => name.charAt(0).toUpperCase() + name.slice(1).replace(/[-_]/g, " ");
let label = (name: string) => plain(name);

/** Lists what each sound does, once the server has said which sounds it knows. */
function explain({ detector, sounds }: ClickSetup) {
  $("click-sounds").hidden = !detector;
  $("click-buttons").hidden = detector;
  if (!detector) return;
  const name = (role: keyof Sounds) => plain(sounds[role][0] ?? "");
  const roles = Object.values(sounds) as string[][];
  label = (heard) => plain(roles.find((names) => names.includes(heard))?.[0] ?? heard);
  HINTS.idle = `${name("start")} twice to start.`;
  HINTS.dictating = `${name("stop")} to stop.`;
  HINTS.review = `${name("stop")} to submit, ${name("start").toLowerCase()} twice to add, or edit it here.`;
  const does: [say: string, does: string][] = [
    [`${name("start")}, twice`, "Start listening. From a draft, it adds more."],
    [name("stop"), "Stop, and keep your words as a draft. Again, and the draft goes out."],
    [`${name("stop")}, with no draft`, "The next part of the reply."],
    [`${name("back")}, with no draft`, "The part before."],
  ];
  $("click-list").replaceChildren(
    ...does.flatMap(([say, what]) => [el("dt", say), el("dd", what)]),
  );
}
void fetch("/clicks.json")
  .then((r) => r.json())
  .then(explain);

export function showClicks(m: Extract<ToPage, { t: "clicks" }>) {
  box.dataset.state = m.state;
  $("c-state").textContent = NAMES[m.state];
  $("c-hint").textContent = m.writing ? "Writing down the last words…" : HINTS[m.state];
  if (m.draft !== draft.value) draft.value = m.draft;
  draft.readOnly = m.state === "dictating";
  button("start").textContent = m.state === "review" ? "Add" : "Start";
  button("start").disabled = m.state === "dictating";
  button("stop").disabled = m.state !== "dictating";
  button("submit").disabled = m.state !== "review";
  button("clear").disabled = false;
}

export function showNoise(m: Extract<ToPage, { t: "noise" }>) {
  const loud = m.power === undefined ? "" : `, loudness ${m.power.toFixed(0)}`;
  const sure = m.prob === undefined ? "" : `, ${Math.round(m.prob * 100)}% sure`;
  $("c-noise").textContent = `${m.near ? "Almost" : "Heard"}: ${label(m.name)}${loud}${sure}.`;
}

/** Shows the panel for a call by clicks, and sends what is pressed or typed there. */
export function clicksPanel(open: boolean, tell?: (m: ToServer) => void) {
  box.hidden = !open;
  if (!tell) return;
  $("c-noise").textContent = "";
  for (const name of ["start", "stop", "submit", "clear"] as const) {
    button(name).onclick = () => tell({ t: "press", do: name });
    button(name).disabled = true; // until the server is ready for it
  }
  draft.oninput = () => tell({ t: "draft", text: draft.value });
}
