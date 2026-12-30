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
  "missed",
  "noted",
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
  missed: "No match",
  noted: "Noted",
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
const PHASE = {
  line: "In line",
  loading: "Loading",
  asked: "Sent",
  reading: "Reading",
  thinking: "Thinking",
  writing: "Writing",
};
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
    parts: el("ol", "", "parts"),
    total: el("p", "", "small"),
  };
  r.box.append(r.words, r.line, r.parts, r.total);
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
        `packet ${p.stage}${p.live ? " live" : ""}${p.live && p.phase ? ` is-${p.phase}` : ""}${p === open ? " open" : ""}`,
      );
      b.type = "button";
      b.setAttribute("aria-label", `${p.title}${p.ms === undefined ? "" : `, ${seconds(p.ms)}`}`);
      b.append(
        icon(p.stage),
        el("span", (p.live && PHASE[p.phase]) || LABEL[p.stage], "name"),
        el("span", p.live ? going(p) : seconds(p.ms), "ms"),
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
  if (m.stage === "brain" && m.live)
    Object.assign(r.packets.brain, {
      since: Date.now(),
      sign: undefined,
      phase: undefined,
      words: 0,
    });
  if (m.stage === "words") r.words.textContent = m.text ? `“${m.text}”` : "(a sound with no words)";
  draw(r);
  if (open === r.packets[m.stage]) show(r, open);
}

const going = (p) => (p.since ? `${Math.floor((Date.now() - p.since) / 1000)} s` : "now");

// What the brain is doing right now, as the brain or Ollama reports it.
export function state(m) {
  const r = rows.get(m.u),
    p = r?.packets.brain;
  if (!p?.live) return;
  Object.assign(p, { phase: m.phase, detail: m.detail, words: m.words });
  if (["thinking", "writing"].includes(m.phase)) p.sign = Date.now();
  draw(r);
  if (open === p) show(r, p);
}
setInterval(() => {
  for (const r of rows.values()) {
    const p = r.packets.brain;
    if (!p?.live) continue;
    const at = r.line.querySelector(".packet.brain .ms");
    if (at) at.textContent = going(p);
    if (open === p) show(r, p);
  }
}, 1000);

// The parts of a reply. Tap one to hear it; the one being read is marked.
let latest;
export function parts(m) {
  const r = row(m.u);
  if (latest && latest !== r)
    for (const b of latest.parts.querySelectorAll("button")) {
      b.disabled = true;
      b.removeAttribute("aria-current");
    }
  latest = r;
  r.parts.replaceChildren(
    ...m.parts.map((text, i) => {
      const li = el("li"),
        b = el("button", text);
      b.type = "button";
      if (i === m.at) b.setAttribute("aria-current", "true");
      b.onclick = () => document.dispatchEvent(new CustomEvent("go-part", { detail: i }));
      li.append(b);
      return li;
    }),
  );
  if (m.more) r.parts.append(el("li", "More is being written…", "small"));
}

export function total(m) {
  const r = row(m.u);
  r.total.textContent = `${seconds(m.ms)} from your last word to the first sound back.`;
  if (m.brainMs !== undefined) remember(m);
}

export function loads(m) {
  const r = rows.get(m.u);
  if (!r) return;
  for (const [stage, load] of Object.entries(m.found))
    if (load && r.packets[stage]) r.packets[stage].load = load;
  const think = m.found.brain;
  if (think && r.packets.brain) {
    r.gpu = think.gpu;
    note(r.u, think);
  }
  if (open && Object.values(r.packets).includes(open)) show(r, open);
}

const TOOLS = { speech: "Speech", claude: "Claude Code", ollama: "Local models" };
function show(r, p) {
  open = p;
  draw(r);
  const body = $("sheet-body");
  const list = el("dl");
  const add = (name, value) => list.append(el("dt", name), el("dd", value));
  if (p.live && p.since) {
    add("Right now", PHASE[p.phase] ?? "Starting");
    add("So far", going(p));
    if (p.words) add("Words written", String(p.words));
    add(
      "Last sign of work",
      p.sign ? `${Math.floor((Date.now() - p.sign) / 1000)} s ago` : "None yet",
    );
  }
  for (const [name, value] of p.facts ?? []) add(name, value);
  if (p.load) {
    add("Server's processor then", `${p.load.cpu.toFixed(0)}%`);
    add("Server's graphics then", `${p.load.gpu.toFixed(0)}%`);
    for (const [tool, cores] of Object.entries(p.load.tools))
      if (cores >= 0.05) add(`${TOOLS[tool]} used`, `${cores.toFixed(1)} of ${p.load.cores} cores`);
  }
  $("sheet-title").replaceChildren(
    icon(p.stage),
    el("span", (p.live && PHASE[p.phase]) || p.title),
  );
  body.replaceChildren();
  if (p.live && p.detail) body.append(el("p", p.detail, "carried"));
  if (p.text) body.append(el("p", p.text, "carried"));
  body.append(list);
  if (p.raw) {
    const more = el("details");
    more.append(
      el(
        "summary",
        p.stage === "noted" ? "The JSON that was saved" : "What was sent, and what it already had",
      ),
      el("pre", p.raw),
    );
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

// Brains side by side. Only the numbers are kept, in this browser.
const KEY = "chatsworth-times";
let times = [];
try {
  times = JSON.parse(localStorage.getItem(KEY)) ?? [];
} catch {
  /* none kept */
}
const keep = () => {
  times = times.slice(-300);
  try {
    localStorage.setItem(KEY, JSON.stringify(times));
  } catch {
    /* private window */
  }
  table();
};
const call = Date.now();
function remember(m) {
  times.push({ id: `${call}-${m.u}`, who: m.who, total: m.ms, first: m.firstMs, brain: m.brainMs });
  keep();
}
function note(u, load) {
  const t = times.findLast((x) => x.id === `${call}-${u}`);
  if (t) {
    t.gpu = load.gpu;
    t.cpu = load.cpu;
    keep();
  }
}
function table() {
  const middle = (list) => {
    const s = list.filter((x) => x !== undefined).sort((a, b) => a - b);
    return s.length ? s[Math.floor(s.length / 2)] : undefined;
  };
  const brains = Map.groupBy
    ? Map.groupBy(times, (t) => t.who)
    : times.reduce((m, t) => m.set(t.who, [...(m.get(t.who) ?? []), t]), new Map());
  $("compare").replaceChildren(
    ...[...brains].map(([who, list]) => {
      const tr = el("tr"),
        gpu = middle(list.map((t) => t.gpu));
      tr.append(
        el("td", who.replace(/,.*| in Ollama.*/, "")),
        el("td", seconds(middle(list.map((t) => t.total)))),
        el("td", seconds(middle(list.map((t) => t.brain)))),
        el("td", gpu === undefined ? "" : `${gpu.toFixed(0)}%`),
        el("td", String(list.length)),
      );
      return tr;
    }),
  );
  $("compare-box").hidden = !times.length;
}
$("forget").onclick = () => {
  times = [];
  keep();
};
table();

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
