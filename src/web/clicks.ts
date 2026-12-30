// Talking with clicks, on the page: where you are, the draft, and buttons that do what the sounds do.
import type { ClickState, ToPage, ToServer } from "../shared/messages.ts";
import { $ } from "./dom.ts";
import { heardSound, nameFor, readSounds } from "./sounds.ts";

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

void readSounds().then((detector) => {
  if (!detector) return;
  const [start, stop] = [nameFor("start"), nameFor("stop")];
  HINTS.idle = `${start} twice to start.`;
  HINTS.dictating = `${stop} to stop.`;
  HINTS.review = `${stop} to submit, ${start.toLowerCase()} twice to add, or edit it here.`;
});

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

export const showNoise = (m: Extract<ToPage, { t: "noise" }>) => {
  $("c-noise").textContent = heardSound(m);
};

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
