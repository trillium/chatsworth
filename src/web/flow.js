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

export function loads(m) {
  const r = rows.get(m.u);
  if (!r) return;
  for (const [stage, load] of Object.entries(m.found))
    if (load && r.packets[stage]) r.packets[stage].load = load;
  if (open && Object.values(r.packets).includes(open)) show(r, open);
}

const TOOLS = { speech: "Speech", claude: "Claude Code", ollama: "Local models" };
function show(r, p) {
  open = p;
  draw(r);
  const body = $("sheet-body");
  const list = el("dl");
  const add = (name, value) => list.append(el("dt", name), el("dd", value));
  for (const [name, value] of p.facts ?? []) add(name, value);
  if (p.load) {
    add("Server's processor then", `${p.load.cpu.toFixed(0)}%`);
    add("Server's graphics then", `${p.load.gpu.toFixed(0)}%`);
    for (const [tool, cores] of Object.entries(p.load.tools))
      if (cores >= 0.05) add(`${TOOLS[tool]} used`, `${cores.toFixed(1)} of ${p.load.cores} cores`);
  }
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

export function loadNow({ now }) {
  const tool = (name) => now.tools[name]?.cores ?? 0;
  const set = (id, share, text) => {
    $(id).querySelector("i").style.width = `${Math.min(100, share || 0)}%`;
    $(id).querySelector("b").textContent = text;
  };
  if (now.cpu === undefined) return;
  set("l-cpu", now.cpu, `${now.cpu.toFixed(0)}%`);
  set("l-gpu", now.gpu, Number.isNaN(now.gpu) || now.gpu === null ? "?" : `${now.gpu.toFixed(0)}%`);
  set(
    "l-mem",
    (100 * now.memoryUsed) / now.memoryAll,
    `${now.memoryUsed.toFixed(0)} of ${now.memoryAll.toFixed(0)} GB`,
  );
  $("l-tools").textContent =
    Object.entries(TOOLS)
      .map(([k, name]) => `${name} ${tool(k).toFixed(1)}`)
      .join(" · ") + ` (cores in use, of ${now.cores})`;
}
for (const [id, name] of [
  ["l-cpu", "cpu"],
  ["l-gpu", "gpu"],
  ["l-mem", "memory"],
])
  $(id).prepend(icon(name));
