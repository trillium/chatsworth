// The Sounds tab: what each sound does, which was heard, and what it did.
import type { ClickAct, ClickSetup, Sounds, ToPage } from "../../contract/messages.ts";
import { $, el } from "./dom.ts";
import { icon } from "./icons.ts";

type Role = keyof Sounds;
const PICTURES: Record<Role, string> = { start: "bird", stop: "click", repeat: "pop" };
const DOES: Record<Role, [when: string, does: string][]> = {
  start: [
    ["Reply", "once. Play the part before."],
    ["Waiting, with clicks", "twice, quickly. Start listening. If the voice is reading, it stops."],
    ["Draft", "twice, quickly. Listen again, and add to the draft."],
  ],
  stop: [
    ["Listening", "Stop, and hold your words as a draft."],
    ["Draft", "Submit the draft."],
    ["Reply", "Play the next part."],
  ],
  repeat: [["Reply", "Play the same part again."]],
};
const DID: Record<ClickAct, string> = {
  start: "started listening",
  stop: "stopped listening",
  submit: "submitted the draft",
  next: "next part",
  previous: "part before",
  repeat: "same part again",
};

let sounds: Sounds = { start: [], stop: [], repeat: [] };
const rows = new Map<Role, { row: HTMLElement; tally: HTMLElement; heard: number; near: number }>();

const plain = (name = "") => name.charAt(0).toUpperCase() + name.slice(1).replace(/[-_]/g, " ");
const ROLES = Object.keys(DOES) as Role[];
export const roleOf = (name: string) => ROLES.find((role) => sounds[role].includes(name));
export const nameFor = (role: Role) => plain(sounds[role][0]);
/** A sound's name as you would say it, whichever of its names the detector used. */
export function soundName(name: string) {
  const role = roleOf(name);
  return role ? nameFor(role) : plain(name);
}

function drawRow(role: Role) {
  const row = el(
    "article",
    "",
    "border-line my-2 flex gap-3 rounded-xl border p-3 [&>.icon_svg]:size-[30px]",
  );
  const body = el("div");
  const head = el("p", "", "my-0");
  const tally = el("span", "", "small");
  const says = el("ul", "", "mt-1.5 list-disc pl-4.5");
  for (const [when, does] of DOES[role]) {
    const li = el("li");
    li.append(el("b", `${when}: `), does);
    says.append(li);
  }
  head.append(el("b", nameFor(role)), " ", tally);
  body.append(head, says);
  row.append(icon(PICTURES[role]), body);
  rows.set(role, { row, tally, heard: 0, near: 0 });
  return row;
}

/** Asks the server which sounds it knows, and lists them if it has something to hear them with. */
export async function readSounds() {
  const setup: ClickSetup = await (await fetch("/clicks.json")).json();
  sounds = setup.sounds;
  $("s-none").hidden = setup.detector;
  $("s-with").hidden = !setup.detector;
  $("s-rows").replaceChildren(...ROLES.map(drawRow));
  return setup.detector;
}

/** A call that the page joins tells its sounds from the start, so the count starts over. */
export function clearSounds() {
  for (const r of rows.values()) {
    r.heard = r.near = 0;
    r.tally.textContent = "";
  }
  $("s-trail").replaceChildren();
}

/** Lights up the sound's row and lists it. Gives the line, to show elsewhere too. */
export function heardSound(m: Extract<ToPage, { t: "noise" }> & { ago?: number }) {
  const role = roleOf(m.name);
  const name = soundName(m.name);
  const text = m.near
    ? `Almost: ${name}`
    : `Heard: ${name}, ${m.did ? DID[m.did] : "nothing to do now"}`;
  const loud = m.power === undefined ? "" : `, loudness ${m.power.toFixed(0)}`;
  const sure = m.prob === undefined ? "" : `, ${Math.round(m.prob * 100)}% sure`;
  const r = role && rows.get(role);
  if (r) {
    r[m.near ? "near" : "heard"]++;
    r.tally.textContent = `heard ${r.heard}${r.near ? `, almost ${r.near}` : ""}`;
    r.row.classList.remove("animate-lit", "animate-near");
    void r.row.offsetWidth; // so the same light can run again
    r.row.classList.add(m.near ? "animate-near" : "animate-lit");
  }
  const li = el("li", "", m.near ? "text-warn" : "");
  const time = new Date(Date.now() - (m.ago ?? 0)).toLocaleTimeString([], { timeStyle: "medium" });
  li.append(el("span", time, "small"), ` ${text}${loud}${sure}`);
  const trail = $("s-trail");
  if (trail.dataset.empty) trail.replaceChildren();
  delete trail.dataset.empty;
  trail.prepend(li);
  while (trail.children.length > 12) trail.lastChild?.remove();
  return `${text}${loud}${sure}.`;
}
