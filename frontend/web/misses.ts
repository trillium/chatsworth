// What the page did not understand, listed under Sounds: the words or the sound, what they were close to, and a clip.
import type { AfterMiss, Miss } from "../../contract/messages.ts";
import { $, el } from "./dom.ts";
import { icon } from "./icons.ts";
import { soundName } from "./sounds.ts";

let clip: HTMLAudioElement | undefined;

const WHY: Record<Miss["kind"], string> = {
  "not a command": "No command matched, so nothing was done.",
  "close to a command": "Close to a command but not the same, so it went to the brain.",
  "almost a sound": "It was not clear enough to count.",
  dropped: "Dropped.",
};
const said = ({ said, button, sound }: AfterMiss) =>
  said
    ? `said “${said}”`
    : button
      ? `pressed ${button}`
      : `made this sound: ${soundName(sound ?? "")}`;

function show(m: Miss) {
  const box = el("details", "", "box");
  const bySound = m.kind === "almost a sound";
  const lines = [m.why ?? WHY[m.kind]];
  if (m.closest && m.closest.score >= 0.5) lines.push(`Closest command: “${m.closest.say}”.`);
  const after = m.next.at(-1);
  if (after) lines.push(`Next you ${said(after)}.`);
  const when = new Date(m.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  box.append(
    el("summary", bySound ? `${soundName(m.heard)}, almost` : `“${m.heard || "no words"}”`),
    el("p", lines.join(" ")),
    el("p", when, "small"),
  );
  if (m.clip) {
    const play = el("button", " Play what it heard", "inline-flex items-center gap-2");
    play.type = "button";
    play.prepend(icon("play"));
    play.onclick = () => {
      clip?.pause();
      clip = new Audio(`/misses/${m.id}.wav`);
      void clip.play();
    };
    box.append(play);
  }
  return box;
}

export async function showMisses() {
  const { on, misses }: { on: boolean; misses: Miss[] } = await (
    await fetch("/misses.json")
  ).json();
  $("s-kept").hidden = !on;
  $("s-not-kept").hidden = on;
  const none = on ? [el("p", "None yet.", "small")] : [];
  $("s-misses").replaceChildren(...(misses.length ? misses.map(show) : none));
}
