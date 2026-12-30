// The Flow view: each thing you say is a row of icons, one for every hand-over. Tap an icon to see what it carried.
import { icon } from "./icons.js";

const $ = (id) => document.getElementById(id);
const el = (tag, text, className) =>
  Object.assign(document.createElement(tag), {
    textContent: text ?? "",
    className: className ?? "",
  });
const ORDER = [
  "mic",
  "words",
  "dropped",
  "command",
  "sent",
  "brain",
  "failed",
  "reply",
  "sound",
  "played",
  "cut",
];
const LABEL = {
  mic: "You",
  words: "Words",
  dropped: "Dropped",
  command: "Command",
  sent: "Sent",
  brain: "Thinking",
  failed: "Failed",
  reply: "Reply",
  sound: "Voice",
  played: "Played",
  cut: "Cut off",
};
const seconds = (ms) =>
  ms === undefined ? "" : ms < 95 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
const rows = new Map();
let open; // the packet shown in the sheet

export function clearFlow() {
  rows.clear();
  $("flow").replaceChildren(el("p", "Starting…", "small"));
  $("sheet").close();
}

function row(u) {
  if (rows.has(u)) return rows.get(u);
  if (!rows.size) $("flow").replaceChildren();
  const r = {
    u,
    packets: {},
    box: el("article", "", "turn"),
    words: el("p", "", "said"),
    line: el("div", "", "line"),
    total: el("p", "", "small"),
  };
  r.box.append(r.words, r.line, r.total);
  $("flow").prepend(r.box);
  rows.set(u, r);
  return r;
}

function draw(r) {
  const all = ORDER.filter((s) => r.packets[s]).map((s) => r.packets[s]);
  const longest = Math.max(
    1,
    ...all.filter((p) => ["words", "brain", "sound"].includes(p.stage)).map((p) => p.ms ?? 0),
  );
  r.line.replaceChildren(
    ...all.map((p) => {
      const b = el(
        "button",
        "",
        `packet ${p.stage}${p.live ? " live" : ""}${p === open ? " open" : ""}`,
      );
      b.type = "button";
      b.setAttribute("aria-label", `${p.title}${p.ms === undefined ? "" : `, ${seconds(p.ms)}`}`);
      b.append(
        icon(p.stage),
        el("span", LABEL[p.stage], "name"),
        el("span", p.live ? "now" : seconds(p.ms), "ms"),
      );
      if (
        ["words", "brain", "sound"].includes(p.stage) &&
        p.ms === longest &&
        !p.live &&
        all.length > 3
      )
        b.classList.add("slowest");
      b.onclick = () => show(r, p);
      return b;
    }),
  );
}

export function packet(m) {
  const r = row(m.u);
  r.packets[m.stage] = Object.assign(r.packets[m.stage] ?? {}, { live: false, text: undefined }, m);
  if (m.stage === "words") r.words.textContent = m.text ? `“${m.text}”` : "(a sound with no words)";
  draw(r);
  if (open === r.packets[m.stage]) show(r, open);
}

export function total(m) {
  const r = row(m.u);
  r.total.textContent = `${seconds(m.ms)} from your last word to the first sound back.`;
}

function show(r, p) {
  open = p;
  draw(r);
  const body = $("sheet-body");
  const list = el("dl");
  const add = (name, value) => list.append(el("dt", name), el("dd", value));
  for (const [name, value] of p.facts ?? []) add(name, value);
  $("sheet-title").replaceChildren(icon(p.stage), el("span", p.title));
  body.replaceChildren();
  if (p.text) body.append(el("p", p.text, "carried"));
  body.append(list);
  if (p.raw) {
    const more = el("details");
    more.append(el("summary", "What was sent, and what it already had"), el("pre", p.raw));
    body.append(more);
  }
  if (!$("sheet").open) $("sheet").showModal();
}
$("sheet-close").append(icon("close"));
$("sheet-close").onclick = () => $("sheet").close();
$("sheet").onclick = (e) => {
  if (e.target === $("sheet")) $("sheet").close();
};
$("sheet").onclose = () => {
  open = undefined;
  for (const r of rows.values()) draw(r);
};
