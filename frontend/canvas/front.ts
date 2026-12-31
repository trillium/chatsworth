// The front page: the reply that counts now, with the part being read as its headline. The replies before it go on the
// slide for earlier ones. The rows themselves are drawn by frontend/web/flow.ts.
import { all, at, follow, textOf, write } from "./watch.ts";

const flow = at("flow");
const earlier = at("earlier");
const band = document.querySelector("#v-now .topic");
const headline = document.querySelector("#v-now .headline");
let rows: HTMLElement[] = []; // newest first
let front: HTMLElement | undefined;
/** The row on the front page. */
export const frontRow = () => front;

const reading = (row: HTMLElement) => row.querySelector(".parts [aria-current]");
/** What came of a row, once that is more than its words. */
const cameOf = (row: HTMLElement) =>
  row.querySelector(".sent, .brain, .missed, .noted, .failed, .looked, .parts li");

function pick() {
  const [newest] = rows;
  if (!newest || cameOf(newest)) return newest;
  // A command like "go next" is about the reply it moves, and a sound that is not yet words is about nothing.
  return rows.find(reading) ?? (front && rows.includes(front) ? front : newest);
}

function arrange() {
  const here = all<HTMLElement>(":scope > .turn", flow);
  if (front && !here.includes(front)) rows = []; // the page cleared it for a new chat
  rows = [...here.filter((row) => !rows.includes(row)), ...rows];
  front = pick();
  if (front && front.parentElement !== flow) flow.append(front);
  const rest = rows.filter((row) => row !== front);
  const inPlace = rest.every((row, i) => earlier.children[i] === row);
  if (!inPlace || earlier.children.length !== rest.length) earlier.replaceChildren(...rest);
}

const ENDS = ["failed", "missed", "noted", "command", "looked", "dropped"];
const titleOf = (packet: Element | null) =>
  (packet?.getAttribute("aria-label") ?? "").replace(/, [\d.]+ m?s$/, "");
/** One line for a row: the part being read, else what came of it, else your words. */
export function lineFor(row: HTMLElement | undefined) {
  if (!row) return "";
  const part = reading(row) ?? row.querySelector(".parts button");
  if (part) return part.textContent ?? "";
  const doing = textOf(".brain.live .name", row);
  if (doing) return `${doing}…`;
  for (const stage of ENDS) {
    const packet = row.querySelector(`.${stage}`);
    if (packet) return titleOf(packet);
  }
  return textOf(".said", row);
}

const SHOWN = 4; // parts listed at once
function listParts(row: HTMLElement) {
  const parts = all<HTMLElement>(".parts li", row);
  const now = parts.findIndex((li) => li.querySelector("[aria-current]"));
  const from = Math.max(0, Math.min(now - 1, parts.length - SHOWN));
  parts.forEach((li, i) => {
    const hide = parts.length < 2 || i < from || i >= from + SHOWN;
    if (li.hidden !== hide) li.hidden = hide;
  });
  const list = row.querySelector<HTMLElement>(".parts");
  const count = `p ${Math.max(0, from)}`; // so that the first one shown keeps its number
  if (list && list.style.counterReset !== count) list.style.counterReset = count;
}

function draw() {
  arrange();
  if (front) listParts(front);
  for (const row of rows)
    if (row !== front) for (const li of all(".parts li", row)) li.hidden = false;
  const words = front && textOf(".said", front);
  const on = textOf("#go") !== "Start call";
  write(band, words ? `You said ${words}` : "The reply");
  write(headline, lineFor(front) || (on ? "Talk now." : "Press Start call and talk."));
}

export const showFront = (then: () => void) =>
  follow(["flow", "earlier", "go"], () => {
    draw();
    then();
  });
