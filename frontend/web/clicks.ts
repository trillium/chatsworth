// Your words, always in view. With clicks they are a draft first, with buttons that do what the sounds do.
import type { ClickState, ToPage, ToServer } from "../../contract/messages.ts";
import { $ } from "./dom.ts";
import { icon } from "./icons.ts";
import { heardSound, nameFor, readSounds } from "./sounds.ts";

const box = $("clicks");
const field = $<HTMLTextAreaElement>("c-draft");
const button = (name: string) => $<HTMLButtonElement>(`c-${name}`);
const BUTTONS = ["start", "stop", "submit", "clear"] as const;
const PICTURES: Record<ClickState, string> = { idle: "bird", dictating: "mic", review: "noted" };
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
/** Whether the server has a detector, so that sounds are listened for. */
export const listensForSounds = readSounds().catch(() => false);
void listensForSounds.then((detector) => {
  if (!detector) return;
  const [start, stop] = [nameFor("start"), nameFor("stop")];
  HINTS.idle = `${start} twice to start.`;
  HINTS.dictating = `${stop} to stop.`;
  HINTS.review = `${stop} to submit, ${start.toLowerCase()} twice to add, or edit it here.`;
});

const say = (picture: string, state: string, hint: string) => {
  $("c-icon").replaceChildren(icon(picture));
  $("c-state").textContent = state;
  $("c-hint").textContent = hint;
};

/** What the box shows before a call, and as one begins. */
export function wordsBox(live: boolean, byClick: boolean) {
  $("c-buttons").hidden = $("c-noise").hidden = !byClick;
  if (live && byClick) return; // the server says where you are
  box.dataset.state = "idle";
  field.readOnly = true;
  for (const name of BUTTONS) button(name).disabled = true;
  if (live) say("mic", "Listening", "Your words are sent when you pause.");
  else if (byClick) say("bird", "Your words", "Start a call, then press Start or make your sound.");
  else say("mic", "Your words", "Start a call and talk. They are sent when you pause.");
}
export const words = () => field.value;
export const showWords = (text: string) => {
  field.value = text;
};

export function showClicks(m: Extract<ToPage, { t: "clicks" }>) {
  box.dataset.state = m.state;
  const hint = m.writing ? "Writing down the last words…" : HINTS[m.state];
  say(PICTURES[m.state], NAMES[m.state], hint);
  if (m.draft !== field.value) field.value = m.draft;
  field.readOnly = m.state === "dictating";
  button("start").textContent = m.state === "review" ? "Add" : "Start";
  button("start").disabled = m.state === "dictating";
  button("stop").disabled = m.state !== "dictating";
  button("submit").disabled = m.state !== "review";
  button("clear").disabled = false;
}
export const showNoise = (m: Extract<ToPage, { t: "noise" }>) => {
  $("c-noise").textContent = heardSound(m);
};

/** Sends what is pressed or typed here. */
export function connectWords(tell: (m: ToServer) => void) {
  for (const name of BUTTONS) button(name).onclick = () => tell({ t: "press", do: name });
  field.oninput = () => tell({ t: "draft", text: field.value });
}
