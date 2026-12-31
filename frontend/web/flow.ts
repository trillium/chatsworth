// The Flow view: each thing you say is a row of icons, one for every hand-over. Tap an icon to see what it carried.
import type {
  Fact,
  Load,
  LoadNow,
  Packet,
  Phase,
  Stage,
  Tool,
  ToPage,
} from "../../contract/messages.ts";
import { $, el } from "./dom.ts";
import { icon } from "./icons.ts";

/** The message with this `t`. */
type Message<T extends ToPage["t"]> = Extract<ToPage, { t: T }>;
/** A packet as it is shown: with what the brain is doing, and how busy the server was. */
type Shown = Omit<Packet, "t"> & {
  /** When the brain began, and its last sign of work. */
  since?: number;
  sign?: number;
  phase?: Phase;
  detail?: string;
  words?: number;
  load?: Load;
};
type Row = {
  u: number;
  packets: Partial<Record<Stage, Shown>>;
  box: HTMLElement;
  words: HTMLElement;
  line: HTMLElement;
  parts: HTMLElement;
  total: HTMLElement;
  said?: Message<"parts">;
};
/** A row as this browser keeps it. */
export type KeptRow = Pick<Row, "u" | "packets" | "said"> & { words: string; total: string };
/** How long one turn took. */
type Timing = {
  id: string;
  who: string;
  total?: number;
  first?: number;
  brain?: number;
  gpu?: number;
  cpu?: number;
};

const ORDER: Stage[] = [
  "mic",
  "words",
  "dropped",
  "missed",
  "noted",
  "command",
  "looked",
  "sent",
  "brain",
  "failed",
  "reply",
  "sound",
  "played",
  "cut",
];
const LABEL: Record<Stage, string> = {
  mic: "You",
  words: "Words",
  dropped: "Dropped",
  missed: "No match",
  noted: "Noted",
  command: "Command",
  looked: "Fetched",
  sent: "Sent",
  brain: "Thinking",
  failed: "Failed",
  reply: "Reply",
  sound: "Voice",
  played: "Played",
  cut: "Cut off",
};
const seconds = (ms?: number) =>
  ms === undefined ? "" : ms < 95 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
const PHASE: Record<Phase, string> = {
  line: "In line",
  loading: "Loading",
  asked: "Sent",
  reading: "Reading",
  thinking: "Thinking",
  writing: "Writing",
};
const rows = new Map<number, Row>();
let open: Shown | undefined; // the packet shown in the sheet

export function clearFlow() {
  rows.clear();
  latest = undefined;
  $("flow").replaceChildren(el("p", "Starting…", "small"));
  $<HTMLDialogElement>("sheet").close();
}

function row(u: number) {
  const known = rows.get(u);
  if (known) return known;
  if (!rows.size) $("flow").replaceChildren();
  const r: Row = {
    u,
    packets: {},
    box: el("article", "", "turn border-b border-line pt-3.5 pb-2.5"),
    words: el("p", "", "said mb-2.5 mt-0 text-[17px]"),
    line: el("div", "", "line flex flex-wrap gap-y-2.5"),
    parts: el("ol", "", "parts"),
    total: el("p", "", "total small mt-2 mb-0"),
  };
  r.box.append(r.words, r.line, r.parts, r.total);
  $("flow").prepend(r.box);
  rows.set(u, r);
  return r;
}

const MOST = 30; // rows kept for when you come back
export const keptFlow = (): KeptRow[] =>
  [...rows.values()].slice(-MOST).map((r) => ({
    u: r.u,
    packets: r.packets,
    said: r.said,
    words: r.words.textContent ?? "",
    total: r.total.textContent ?? "",
  }));
/** Shows the rows again. Their parts can be tapped once a call carries them on. */
export function restoreFlow(kept: KeptRow[]) {
  for (const { u, packets, said, words, total } of kept) {
    const r = row(u);
    for (const p of Object.values(packets)) p.live = false;
    r.packets = packets;
    r.words.textContent = words;
    r.total.textContent = total;
    draw(r);
    if (said) parts({ ...said, more: false });
    for (const b of r.parts.querySelectorAll("button")) b.disabled = true;
  }
}

const phaseOf = (p: Shown) => (p.live && p.phase ? PHASE[p.phase] : undefined);
function draw(r: Row) {
  const all = ORDER.flatMap((s) => r.packets[s] ?? []);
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
        el("span", phaseOf(p) ?? LABEL[p.stage], "name"),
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

export function packet(m: Packet & { ago?: number }) {
  const r = row(m.u);
  const p: Shown = Object.assign(r.packets[m.stage] ?? {}, { live: false, text: undefined }, m);
  r.packets[m.stage] = p;
  if (m.stage === "brain" && m.live)
    Object.assign(p, {
      since: Date.now() - (m.ago ?? 0),
      sign: undefined,
      phase: undefined,
      words: 0,
    });
  if (m.stage === "words") r.words.textContent = m.text ? `“${m.text}”` : "(a sound with no words)";
  draw(r);
  if (open === p) show(r, p);
}

const going = (p: Shown) => (p.since ? `${Math.floor((Date.now() - p.since) / 1000)} s` : "now");

// What the brain is doing right now, as the brain or Ollama reports it.
export function state(m: Message<"state">) {
  const r = rows.get(m.u);
  const p = r?.packets.brain;
  if (!r || !p?.live) return;
  Object.assign(p, { phase: m.phase, detail: m.detail, words: m.words });
  if (m.phase === "thinking" || m.phase === "writing") p.sign = Date.now();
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
let latest: Row | undefined;
export function parts(m: Message<"parts">) {
  const r = row(m.u);
  if (latest && latest !== r)
    for (const b of latest.parts.querySelectorAll("button")) {
      b.disabled = true;
      b.removeAttribute("aria-current");
    }
  latest = r;
  r.said = m;
  r.parts.replaceChildren(
    ...m.parts.map((text, i) => {
      const li = el("li");
      const b = el("button", text);
      b.type = "button";
      if (i === m.at) b.setAttribute("aria-current", "true");
      b.onclick = () => document.dispatchEvent(new CustomEvent("go-part", { detail: i }));
      li.append(b);
      return li;
    }),
  );
  if (m.more) r.parts.append(el("li", "More is being written…", "small"));
}

export function total(m: Message<"total"> & { ago?: number }) {
  const r = row(m.u);
  r.total.textContent = `${seconds(m.ms)} from your last word to the first sound back.`;
  if (m.brainMs !== undefined && m.ago === undefined) remember(m); // not again for each page that joins
}

export function loads(m: Message<"loads">) {
  const r = rows.get(m.u);
  if (!r) return;
  for (const [stage, load] of Object.entries(m.found)) {
    const p = r.packets[stage as Stage];
    if (load && p) p.load = load;
  }
  const think = m.found.brain;
  if (think && r.packets.brain) note(r.u, think);
  if (open && Object.values(r.packets).includes(open)) show(r, open);
}

const TOOLS: Record<Tool, string> = {
  speech: "Speech",
  claude: "Claude Code",
  ollama: "Local models",
};
const CARRIED = "text-[17px] whitespace-pre-wrap wrap-anywhere";
function show(r: Row, p: Shown) {
  open = p;
  draw(r);
  const body = $("sheet-body");
  const list = el("dl");
  const add = (...[name, value]: Fact) => list.append(el("dt", name), el("dd", value));
  if (p.live && p.since) {
    add("Right now", phaseOf(p) ?? "Starting");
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
      if (cores >= 0.05)
        add(`${TOOLS[tool as Tool]} used`, `${cores.toFixed(1)} of ${p.load.cores} cores`);
  }
  $("sheet-title").replaceChildren(icon(p.stage), el("span", phaseOf(p) ?? p.title));
  body.replaceChildren();
  if (p.live && p.detail) body.append(el("p", p.detail, CARRIED));
  if (p.text) body.append(el("p", p.text, CARRIED));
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
  if (!sheet.open) sheet.showModal();
}
const sheet = $<HTMLDialogElement>("sheet");
$("sheet-close").append(icon("close"));
$("sheet-close").onclick = () => sheet.close();
sheet.onclick = (e) => {
  if (e.target === sheet) sheet.close();
};
sheet.onclose = () => {
  open = undefined;
  for (const r of rows.values()) draw(r);
};

// Brains side by side. Only the numbers are kept, in this browser.
const KEY = "chatsworth-times";
let times: Timing[] = [];
try {
  times = JSON.parse(localStorage.getItem(KEY) ?? "[]");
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
function remember(m: Message<"total">) {
  times.push({
    id: `${call}-${m.u}`,
    who: m.who ?? "",
    total: m.ms,
    first: m.firstMs,
    brain: m.brainMs,
  });
  keep();
}
function note(u: number, load: Load) {
  const t = times.findLast((x) => x.id === `${call}-${u}`);
  if (t) {
    t.gpu = load.gpu;
    t.cpu = load.cpu;
    keep();
  }
}
function table() {
  const middle = (list: (number | undefined)[]) => {
    const s = list.filter((x) => x !== undefined).sort((a, b) => a - b);
    return s.length ? s[Math.floor(s.length / 2)] : undefined;
  };
  const brains = new Map<string, Timing[]>();
  for (const t of times) brains.set(t.who, [...(brains.get(t.who) ?? []), t]);
  $("compare").replaceChildren(
    ...[...brains].map(([who, list]) => {
      const tr = el("tr");
      const gpu = middle(list.map((t) => t.gpu));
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

export function loadNow({ now }: { now: LoadNow }) {
  const tool = (name: Tool) => now.tools[name]?.cores ?? 0;
  const set = (id: string, share: number | null, text: string) => {
    const [bar, number] = [$(id).querySelector("i"), $(id).querySelector("b")];
    if (bar) bar.style.width = `${Math.min(100, share || 0)}%`;
    if (number) number.textContent = text;
  };
  if (now.cpu === undefined) return;
  set("l-cpu", now.cpu, `${now.cpu.toFixed(0)}%`);
  set("l-gpu", now.gpu, now.gpu === null || Number.isNaN(now.gpu) ? "?" : `${now.gpu.toFixed(0)}%`);
  set(
    "l-mem",
    (100 * now.memoryUsed) / now.memoryAll,
    `${now.memoryUsed.toFixed(0)} of ${now.memoryAll.toFixed(0)} GB`,
  );
  const used = Object.entries(TOOLS).map(([k, name]) => `${name} ${tool(k as Tool).toFixed(1)}`);
  $("l-tools").textContent = `${used.join(" · ")} (cores in use, of ${now.cores})`;
}
for (const [id, name] of [
  ["l-cpu", "cpu"],
  ["l-gpu", "gpu"],
  ["l-mem", "memory"],
])
  $(id).prepend(icon(name));
