// The Files tab: this page's real folder, lit up by what its code is doing.
// The server's side comes from /codemap/live, this device's side from codemap/browser.js. It does not count itself.
import type {
  BrowserTrouble,
  MappedFunction,
  MapSnapshot,
  MapUpdate,
  OpenedFile,
  Program,
  Ran,
  ReadFile,
  Side,
  TreeNode,
  Trouble,
} from "../../contract/codemap.ts";
import { $, el } from "./dom.ts";
import { recall, remember } from "./keep.ts";

/** How much is known of a file, from nothing to trouble. */
type State = "none" | "unsure" | "loaded" | "used" | "caught" | "failed";
/** A row that shows a state, and what it shows now. */
type Shown = {
  row: HTMLElement;
  icon: HTMLElement;
  word: HTMLElement;
  meta: HTMLElement;
  name?: HTMLElement;
  state?: State;
  face?: string;
  hot?: boolean;
  said?: string;
};
/** A file with a square for each function, or a folder with the paths in it. */
type NodeRow = Shown & { node: TreeNode; cells: Map<number, HTMLElement>; paths?: string[] };
type Numbered = MappedFunction & { id: number };
/** An error from either side, placed in a file. */
type Placed = (Trouble | BrowserTrouble) & {
  from: { file: string; line?: number };
  by?: Trouble["by"];
  before?: boolean;
  lostTurn?: boolean;
};
type Look = {
  path: string;
  given?: Program;
  fns: Numbered[];
  info?: MapSnapshot["files"][string];
  read?: ReadFile;
  held?: OpenedFile;
  fetched?: number;
  worklet?: ReadFile;
  mine: Placed[];
  last: number;
  lastFn?: Numbered;
  used: number;
  state: State;
};
type Step = { file: string; side: Side; at: number; names: Map<string, number> };

const PATHS: Record<string, string> = {
  none: '<path d="M10.1 2.182a10 10 0 0 1 3.8 0"/><path d="M13.9 21.818a10 10 0 0 1-3.8 0"/><path d="M17.609 3.721a10 10 0 0 1 2.69 2.7"/><path d="M2.182 13.9a10 10 0 0 1 0-3.8"/><path d="M20.279 17.609a10 10 0 0 1-2.7 2.69"/><path d="M21.818 10.1a10 10 0 0 1 0 3.8"/><path d="M3.721 6.391a10 10 0 0 1 2.7-2.69"/><path d="M6.391 20.279a10 10 0 0 1-2.69-2.7"/>',
  loaded: '<circle cx="12" cy="12" r="10"/>',
  used: '<circle cx="12" cy="12" r="10"/><path d="m16 9-5.5 5.5L8 12"/>',
  now: '<path d="M15.914 4a1.5 1.5 0 0 0-2.474-1.561l-9 9A1.5 1.5 0 0 0 5.5 14h4.002a.5.5 0 0 1 .471.666L8.086 20a1.5 1.5 0 0 0 2.475 1.56l9-9A1.5 1.5 0 0 0 18.5 10h-3.997a.5.5 0 0 1-.472-.667z"/>',
  caught:
    '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  failed:
    '<path d="m15 9-6 6"/><path d="M2.586 16.726A2 2 0 0 1 2 15.312V8.688a2 2 0 0 1 .586-1.414l4.688-4.688A2 2 0 0 1 8.688 2h6.624a2 2 0 0 1 1.414.586l4.688 4.688A2 2 0 0 1 22 8.688v6.624a2 2 0 0 1-.586 1.414l-4.688 4.688a2 2 0 0 1-1.414.586H8.688a2 2 0 0 1-1.414-.586z"/><path d="m9 9 6 6"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  folder:
    '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  server:
    '<rect width="20" height="8" x="2" y="2" rx="2" ry="2"/><rect width="20" height="8" x="2" y="14" rx="2" ry="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>',
  browser: '<rect x="6" y="2" width="12" height="20" rx="2" ry="2"/><path d="M12 18h.01"/>',
  hidden:
    '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.8 10.8 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>',
  unsure:
    '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.8 10.8 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
}; // Lucide 1.97.0, ISC License
const WORD: Record<State, string> = {
  none: "Not loaded",
  unsure: "Can't tell",
  loaded: "Loaded",
  used: "Used",
  caught: "Error, handled",
  failed: "Failed",
};
const RANK: State[] = ["none", "unsure", "loaded", "used", "caught", "failed"];
const URLS: Record<string, string> = { "/": "index.html" };

const icon = (name: string) => {
  const s = el("span", "", `icon i-${name}`);
  s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
  return s;
};
const ago = (t: number) => {
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  return s < 1
    ? "now"
    : s < 60
      ? `${s} s ago`
      : s < 3600
        ? `${Math.floor(s / 60)} min ago`
        : `${Math.floor(s / 3600)} h ago`;
};
const clock = (t: number) =>
  new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
const times = (n: number) => (n === 1 ? "once" : `${n.toLocaleString()} times`);

const eyes = globalThis.browserMap;
/** What the server has told, once it has. Everything below runs after that. */
let all: MapSnapshot;
let source: EventSource | undefined;
let offset: number | undefined;
let base: number[] = [];
let since = 0;
let sinceWords = "since the server started";
const lost: number[] = []; // when a turn failed, as the page itself reports it
const total = new Map<number, { n: number; last: number }>(); // by function, in this device's time
const nodes = new Map<string, NodeRow>(); // by path
let openFile: (() => void) | undefined;

export function turnLost() {
  lost.push(Date.now());
}

// A new call starts the map afresh, whether or not the tab is open.
export async function callStarted() {
  if (!eyes) return;
  since = Date.now();
  sinceWords = "since this call started";
  fold(eyes.take());
  let theirs: number[] = [];
  try {
    theirs = (await (await fetch("/codemap/counts")).json()).count;
  } catch {
    return; /* the map is off */
  }
  base = theirs;
  for (const [id, c] of total) if (!base[id]) base[id] = c.n; // this device's side
  trail.length = 0;
  paintAll();
}

const here = (t: number) => t + (offset ?? 0); // the server's clock, in this device's time
function fold(ran: Ran[], theirs = false) {
  for (const [id, n, , last] of ran) {
    const c = total.get(id) ?? { n: 0, last: 0 };
    c.n += n;
    c.last = theirs ? here(last) : last;
    total.set(id, c);
  }
}

// ---- what is known about one file
const byFile = new Map<string, Numbered[]>(); // its functions, by path
function index() {
  byFile.clear();
  all.fns.forEach((f, id) => {
    if (f.old) return;
    const its = byFile.get(f.file) ?? [];
    its.push({ ...f, id });
    byFile.set(f.file, its);
  });
}
const ranSince = (id: number) => {
  const c = total.get(id);
  return c && c.last >= since ? Math.max(1, c.n - (base[id] ?? 0)) : 0;
};
const urlFile = (url: string) => `${all.page}/${URLS[url] ?? url.slice(1)}`;
function errorsNow() {
  const list = [
    ...all.errors.map((e) => ({ ...e, at: here(e.at) })),
    ...(eyes?.errors ?? []).map((e) => {
      const by = e.catch === undefined ? undefined : all.catches[e.catch];
      const from = e.origin ? { file: urlFile(e.origin.url), line: e.origin.line } : by;
      return { ...e, by, from };
    }),
  ].flatMap(({ from, ...e }): Placed[] => (from && e.at >= since ? [{ ...e, from }] : []));
  for (const when of lost) {
    const e = list.filter((x) => x.at <= when + 300 && x.at > when - 2000 && x.by).at(-1);
    if (e) e.lostTurn = true;
  }
  return list;
}
const fnAt = (file: string, line = 0) =>
  (byFile.get(file) ?? [])
    .filter((f) => f.line <= line && f.end >= line)
    .sort((a, b) => a.end - a.line - (b.end - b.line))[0];

function look(path: string, errors: Placed[]): Look {
  const fns = byFile.get(path) ?? [];
  const [info, read, held] = [all.files[path], all.reads[path], all.opened[path]];
  const name = path.startsWith(`${all.page}/`) ? path.slice(all.page.length + 1) : undefined;
  const url = name === "index.html" ? "/" : `/${name}`;
  const fetched = name ? eyes?.loaded.get(url) : undefined;
  const worklet = name ? eyes?.worklets.get(url) : undefined;
  const mine = errors.filter((e) => e.from.file === path);
  const given = all.programs.find((p) => p.given?.some((g) => path.startsWith(`${g}/`)));
  let last = 0;
  let lastFn: Numbered | undefined;
  let used = 0;
  for (const f of fns) {
    const c = total.get(f.id);
    if (!c || !ranSince(f.id)) continue;
    used++;
    if (c.last > last) {
      last = c.last;
      lastFn = f;
    }
  }
  if (worklet && worklet.at >= since) {
    last = worklet.at;
    used = used || 1;
  }
  const state = mine.some((e) => e.crash || e.lostTurn)
    ? "failed"
    : mine.length
      ? "caught"
      : used
        ? "used"
        : info || read || held || fetched
          ? "loaded"
          : given
            ? "unsure"
            : "none";
  return { path, given, fns, info, read, held, fetched, worklet, mine, last, lastFn, used, state };
}

// ---- drawing the folder
const size = (b: number) =>
  b < 1000
    ? `${b} bytes`
    : b < 1e6
      ? `${(b / 1000).toFixed(0)} KB`
      : b < 1e9
        ? `${(b / 1e6).toFixed(0)} MB`
        : `${(b / 1e9).toFixed(1)} GB`;
const filesIn = (node: TreeNode): string[] =>
  node.children ? node.children.flatMap(filesIn) : [node.path];

const newRow = (row: HTMLElement): Shown => ({
  row,
  icon: el("span", "", "f-state"),
  word: el("span", "", "sr-only"),
  meta: el("span", "", "f-meta"),
});

function drawNode(at: TreeNode, depth: number, open: boolean): HTMLElement {
  let node = at;
  let label = node.name;
  while (node.children?.length === 1 && node.children[0].children) {
    node = node.children[0];
    label += `/${node.name}`;
  } // a folder that only holds a folder shares its line
  const row = el("button", "", `f-row${node.children ? " f-folder" : ""}`);
  const n: NodeRow = { ...newRow(row), node, cells: new Map() };
  row.type = "button";
  row.style.setProperty("--depth", String(depth));
  row.append(
    ...(node.children ? [icon("chevron")] : []),
    n.icon,
    n.word,
    el("span", label, "f-name"),
    n.meta,
  );
  nodes.set(node.path, n);
  const box = el("div");
  box.append(row);
  if (node.children) {
    const inner = el("div", "", "f-inner");
    inner.append(...node.children.map((c) => drawNode(c, depth + 1, openAtFirst(c))));
    inner.hidden = !(folders[node.path] ?? open);
    row.setAttribute("aria-expanded", String(!inner.hidden));
    row.onclick = () => {
      inner.hidden = !inner.hidden;
      row.setAttribute("aria-expanded", String(!inner.hidden));
      folders[node.path] = !inner.hidden;
      remember("folders", folders);
    };
    n.paths = filesIn(node);
    box.append(inner);
  } else {
    const fns = byFile.get(node.path) ?? [];
    n.cells = new Map(fns.map((f) => [f.id, el("i")]));
    if (fns.length) {
      const strip = el("span", "", "f-cells");
      strip.setAttribute("aria-hidden", "true");
      strip.append(...n.cells.values());
      row.append(strip);
    }
    row.onclick = () => void showFile(at.path);
  }
  return box;
}
const folders = recall<Record<string, boolean>>("folders", {}); // the ones you opened or closed
const touched = (node: TreeNode) =>
  filesIn(node).some(
    (p) =>
      all.files[p] ||
      all.reads[p] ||
      all.opened[p] ||
      all.programs.some((x) => x.given?.some((g) => p.startsWith(`${g}/`))),
  );
const CODE = ["frontend", "backend", "contract"]; // where this page's own code is
const mainOnes = () => all.tree.filter((n) => CODE.includes(n.path) || (n.children && touched(n)));
let drawn: number;
const openAtFirst = (node: TreeNode) => !/\/(codemap|models|test)$/.test(node.path);

function draw() {
  nodes.clear();
  const main = mainOnes();
  const rest = all.tree.filter((n) => !main.includes(n));
  drawn = main.length;
  main.sort((a, b) => Number(CODE.includes(b.path)) - Number(CODE.includes(a.path)));
  $("f-tree").replaceChildren(
    ...main.map((n) => {
      const box = drawNode(n, 0, n.path !== "certs" && n.path !== "node_modules");
      if (n.path === "node_modules")
        box
          .querySelector(".f-inner")
          ?.prepend(
            el(
              "p",
              "Of the installed packages, only the files that loaded are shown.",
              "small f-note",
            ),
          );
      return box;
    }),
    drawNode(
      { name: `Not used by this page (${rest.length})`, path: "(rest)", children: rest },
      0,
      false,
    ),
  );
}

function put(n: Shown, state: State, hot: boolean, meta: string) {
  const face = hot && RANK.indexOf(state) < 4 ? "now" : state;
  if (n.face !== face) {
    n.icon.replaceChildren(icon(face));
    n.face = face;
  }
  if (n.state !== state) {
    n.row.classList.remove(`s-${n.state}`);
    n.row.classList.add(`s-${state}`);
    n.word.textContent = `${WORD[state]}: `;
    n.state = state;
  }
  if (n.hot !== hot) {
    n.row.classList.toggle("hot", hot);
    n.hot = hot;
  }
  if (n.said !== meta) {
    n.meta.replaceChildren(...meta.split(" · ").map((part) => el("span", part)));
    n.said = meta;
  }
}

function paintAll() {
  if (!nodes.size) return;
  const errors = errorsNow();
  const looks = new Map<string, Look>();
  const tally: Record<State, number> = {
    none: 0,
    unsure: 0,
    loaded: 0,
    used: 0,
    caught: 0,
    failed: 0,
  };
  for (const [path, n] of nodes) {
    if (n.paths) continue;
    const l = look(path, errors);
    const hot = Date.now() - l.last < 1000;
    looks.set(path, l);
    const bad = l.mine.at(-1);
    put(
      n,
      l.state,
      hot,
      bad
        ? bad.from.line
          ? `line ${bad.from.line}`
          : "line not known"
        : l.used
          ? `${l.lastFn?.name ?? "sound"} · ${ago(l.last)}`
          : l.held
            ? "held open"
            : l.state === "loaded"
              ? "loaded"
              : l.given
                ? "can't tell"
                : "",
    );
    for (const [id, cell] of n.cells) {
      const on = ranSince(id) > 0;
      const ago = Date.now() - (total.get(id)?.last ?? 0);
      const now = `${on ? "on" : ""}${on && ago < 1000 ? " hot" : ""}${l.mine.some((e) => fnAt(path, e.from.line)?.id === id) ? " bad" : ""}`;
      if (cell.className !== now) cell.className = now;
    }
  }
  for (const [path, n] of nodes) {
    if (!n.paths) continue;
    const inside = n.paths.map((p) => looks.get(p) ?? look(p, errors));
    const worst = RANK[Math.max(0, ...inside.map((l) => RANK.indexOf(l.state)))];
    if (path !== "(rest)")
      put(
        n,
        worst,
        inside.some((l) => Date.now() - l.last < 1000),
        `${inside.filter((l) => l.used).length} of ${inside.length} used`,
      );
    else put(n, worst, false, "");
  }
  const rest = new Set(nodes.get("(rest)")?.paths);
  for (const [path, l] of looks) if (!rest.has(path)) tally[l.state]++;
  for (const s of RANK) $(`n-${s}`).textContent = String(tally[s]);
  $("f-since").textContent = `Used and errors count ${sinceWords}.`;
  paintPrograms();
  paintTrail();
  if (openFile) openFile();
}

// ---- the path just taken: files in the order they ran, newest first
const trail: Step[] = [];
const baseName = (path: string) => path.split("/").at(-1) ?? path;
const place = (file: string) =>
  file.match(/.*node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1] ?? baseName(file); // a package counts as one place
const often = new Map<number, number>(); // in how many of the last updates a function ran
const steady = new Set<number>();
function follow(ran: Ran[], theirs = false) {
  for (const [id] of ran) often.set(id, Math.min(12, (often.get(id) ?? 0) + 2));
  for (const [id, n] of often) {
    if ((all.fns[id]?.side === "server") !== theirs) continue;
    if (n >= 8) steady.add(id);
    if (n <= 1) {
      often.delete(id);
      steady.delete(id);
    } else often.set(id, n - 1);
  }
  for (const [id, n, first] of ran) {
    const f = all.fns[id];
    if (!f || steady.has(id)) continue;
    const top = trail[0];
    const at = theirs ? here(first) : first;
    if (top?.file === place(f.file) && at - top.at < 1500) {
      top.names.set(f.name, (top.names.get(f.name) ?? 0) + n);
      top.at = Math.max(top.at, at);
    } else trail.unshift({ file: place(f.file), side: f.side, at, names: new Map([[f.name, n]]) });
  }
  trail.length = Math.min(trail.length, 60);
}
let long = false;
function paintTrail() {
  const shown = trail.slice(0, long ? 40 : 5);
  $("f-trail").replaceChildren(
    ...shown.map((t) => {
      const li = el("li");
      const names = [...t.names].reverse();
      li.append(
        icon(t.side),
        el("b", t.file),
        el(
          "span",
          names
            .slice(0, 4)
            .map(([name, n]) => (n > 1 ? `${name} ×${n}` : name))
            .join(", ") + (names.length > 4 ? `, ${names.length - 4} more` : ""),
        ),
        el("time", ago(t.at)),
      );
      return li;
    }),
  );
  if (!shown.length)
    $("f-trail").append(el("li", "Nothing yet. Start a call, or tap around.", "small"));
  $("f-long").hidden = trail.length <= 5;
  $("f-long").textContent = long ? "Show less" : `Show ${Math.min(40, trail.length)}`;
  const going = [
    ...new Set(
      [...steady]
        .filter((id) => Date.now() - (total.get(id)?.last ?? 0) < 1500)
        .map((id) => place(all.fns[id].file)),
    ),
  ];
  $("f-steady").textContent = going.length
    ? `Running all the time right now: ${going.join(", ")}.`
    : "";
}

// ---- programs the map cannot see inside
const CALLED: Record<string, string> = {
  claude: "Claude Code",
  "127.0.0.1:11434": "Ollama",
  ioreg: "ioreg (graphics load)",
  ps: "ps (processor load)",
  vm_stat: "vm_stat (memory)",
};
const called = (p: Program) =>
  CALLED[p.name] ?? (p.name.startsWith("pi-speech") ? "Speech program" : p.name);
const bytes = (n: number) =>
  n < 1000 ? `${n} bytes` : n < 1e6 ? `${(n / 1000).toFixed(1)} KB` : `${(n / 1e6).toFixed(1)} MB`;
const programRows = new Map<string, Shown>();
function lookProgram(p: Program): { state: State; at: number } {
  const at = here(p.at ?? 0);
  const bad = p.failedAt && here(p.failedAt) >= since;
  return {
    state: bad
      ? p.kind === "program"
        ? "failed"
        : "caught"
      : at >= since
        ? "used"
        : p.running.length
          ? "loaded"
          : "none",
    at,
  };
}
function paintPrograms() {
  const owner = (p: Program) => all.programs.find((x) => x.listens?.includes(p.name));
  for (const p of all.programs) {
    let n = programRows.get(p.name);
    if (!n) {
      const row = el("button", "", "f-row");
      row.type = "button";
      row.style.setProperty("--depth", "0");
      const name = el("span", called(p), "f-name");
      n = { ...newRow(row), name };
      row.append(n.icon, n.word, name, icon("hidden"), n.meta);
      row.onclick = () => showProgram(p);
      programRows.set(p.name, n);
      $("f-programs").append(row);
    }
    const by = owner(p);
    if (by && n.name) n.name.textContent = `${called(by)}, over the network`;
    const l = lookProgram(p);
    put(
      n,
      l.state,
      Date.now() - l.at < 1000,
      p.failedAt && l.state !== "used"
        ? (p.end ?? "")
        : p.running.length
          ? `running · ${ago(l.at)}`
          : `${times(p.starts)} · ${ago(l.at)}`,
    );
  }
  $("f-programs-none").hidden = all.programs.length > 0;
}

// ---- one file, up close
const facts = (list: [name: string, value?: string][]) => {
  const dl = el("dl");
  for (const [k, v] of list) if (v !== undefined && v !== "") dl.append(el("dt", k), el("dd", v));
  return dl;
};
const fileSheet = $<HTMLDialogElement>("file-sheet");
function sheet(title: string, state: State, fill: HTMLElement[]) {
  $("file-title").replaceChildren(icon(state), el("span", title));
  $("file-title").className = `s-${state} my-0 flex items-center gap-2.5`;
  $("file-body").replaceChildren(...fill);
  if (!fileSheet.open) fileSheet.showModal();
}
const loadedBy = (l: Look) =>
  [
    l.info && `Node on the server loaded its code at ${clock(here(l.info.at))}.`,
    !l.info && l.read && `The server read it, last at ${clock(here(l.read.at))}.`,
    l.fetched && `This device fetched it at ${clock(l.fetched)}.`,
    l.held && `The program ${l.held.by} has it open.`,
  ]
    .filter(Boolean)
    .join(" ");

async function showFile(path: string) {
  const about = el("p", "", "text-[17px] whitespace-pre-wrap wrap-anywhere");
  const top = el("div");
  const list = el("ul", "", "f-fns");
  const rows = new Map<number, Shown>();
  const paint = () => {
    const l = look(path, errorsNow());
    const n = nodes.get(path);
    top.replaceChildren(
      ...l.mine
        .slice(-5)
        .reverse()
        .map((e) => {
          const box = el("div", "", `box ${e.crash || e.lostTurn ? "s-failed" : "s-caught"}`);
          const f = fnAt(path, e.from.line);
          const came = e.from.line
            ? `Came from line ${e.from.line}${f ? `, in ${f.name}` : ""}`
            : "Line not known";
          const caught = e.by
            ? `Caught by ${baseName(e.by.file)}, line ${e.by.line}${e.by.inside ? `, in ${e.by.inside}` : ""}.`
            : `Nothing caught it${e.before ? ", and the server stopped" : ""}.`;
          box.append(
            el("b", `${e.kind}: ${e.message}`),
            el(
              "p",
              `${came}, ${ago(e.at)}. ${caught}${e.lostTurn ? " Your turn failed because of it." : ""}`,
              "small",
            ),
          );
          return box;
        }),
      facts([
        ["Now", WORD[l.state]],
        ["Last ran", l.last ? `${l.lastFn?.name ?? "its sound code"}, ${ago(l.last)}` : undefined],
        ["Functions that ran", l.fns.length ? `${l.used} of ${l.fns.length}` : undefined],
        ["Pieces of sound it sent", l.worklet ? l.worklet.n.toLocaleString() : undefined],
        [
          "Runs on",
          l.fns.length
            ? l.fns[0].side === "server"
              ? "The server"
              : "This device"
            : l.worklet
              ? "This device, on the sound thread"
              : undefined,
        ],
        ["Size", n && size(n.node.size ?? 0)],
      ]),
      el(
        "p",
        loadedBy(l) ||
          (l.given
            ? `The page gave this folder to a program it can't see inside (${called(l.given)}), so whether this file was opened isn't known.`
            : "Nothing has asked for this file."),
        "small",
      ),
      ...(l.info?.uncounted ? [el("p", l.info.uncounted, "small")] : []),
      ...(l.worklet
        ? [
            el(
              "p",
              "Sound code runs on a thread the map can't enter. Each piece of sound that arrives shows that it ran.",
              "small",
            ),
          ]
        : []),
    );
    for (const [id, r] of rows) {
      const at = total.get(id)?.last ?? 0;
      const k = ranSince(id);
      const bad = l.mine.find((e) => fnAt(path, e.from.line)?.id === id);
      put(
        r,
        bad ? (bad.crash || bad.lostTurn ? "failed" : "caught") : k ? "used" : "loaded",
        Date.now() - at < 1000,
        k ? `${times(k)}, ${ago(at)}` : "not run",
      );
    }
  };
  const lastRun = (f: Numbered) => (ranSince(f.id) ? (total.get(f.id)?.last ?? 0) : 0);
  const byTime = (a: Numbered, b: Numbered) => lastRun(b) - lastRun(a) || a.line - b.line;
  for (const f of [...(byFile.get(path) ?? [])].sort(byTime)) {
    const row = el("li");
    const n = newRow(row);
    row.append(
      n.icon,
      n.word,
      el("span", f.name, "f-name"),
      el("span", `line ${f.line}`, "small"),
      n.meta,
    );
    rows.set(f.id, n);
    list.append(row);
  }
  openFile = paint;
  paint();
  sheet(baseName(path), look(path, errorsNow()).state, [
    el("p", path, "small"),
    about,
    top,
    ...(rows.size ? [el("h2", "Its functions, last to run first"), list] : []),
  ]);
  const said = await (await fetch(`/codemap/about?file=${encodeURIComponent(path)}`))
    .json()
    .catch(() => ({}));
  about.textContent = said.about ?? "";
}
function showProgram(first: Program) {
  const box = el("div");
  openFile = () => {
    const p = all.programs.find((x) => x.name === first.name) ?? first;
    const l = lookProgram(p);
    box.replaceChildren(
      p.kind === "program"
        ? facts([
            ["Now", p.running.length ? `Running, process ${p.running.join(", ")}` : "Not running"],
            ["Started", times(p.starts)],
            ["Sent to it", bytes(p.sent)],
            ["Came back from it", bytes(p.got)],
            ["Last sign", ago(l.at)],
            ["Last one", p.end],
            ["Ended badly", p.failed ? times(p.failed) : undefined],
            ["Program", p.path],
          ])
        : facts([
            ["Asked", times(p.starts)],
            ["Last asked for", p.path],
            ["Last answer", p.end],
            ["Failed", p.failed ? times(p.failed) : undefined],
            ["Last sign", ago(l.at)],
            ["Address", p.name],
          ]),
    );
  };
  openFile();
  sheet(called(first), lookProgram(first).state, [
    box,
    el(
      "p",
      first.kind === "program"
        ? "The map can't see inside this program. Node says when it starts and ends, and its pipes count what goes in and out. Sound travels over the network, so it isn't in those counts."
        : "The map can't see what happens at the other end. Node says when the page asks, and what it got back.",
      "small",
    ),
  ]);
}
$("file-close").append(icon("close"));
$("file-close").onclick = () => fileSheet.close();
fileSheet.onclick = (e) => {
  if (e.target === fileSheet) fileSheet.close();
};
fileSheet.onclose = () => {
  openFile = undefined;
};
$("f-long").onclick = () => {
  long = !long;
  paintTrail();
};
$("f-clear").onclick = () => {
  since = Date.now();
  sinceWords = `since you cleared it at ${clock(since)}`;
  base = [];
  for (const [id, c] of total) base[id] = c.n;
  trail.length = lost.length = 0;
  paintAll();
};
for (const s of RANK)
  $("f-legend").append(
    Object.assign(el("li", "", `s-${s}`), {
      innerHTML: `${icon(s).outerHTML}<span>${WORD[s]}</span><b id="n-${s}">0</b>`,
    }),
  );

// ---- listening, only while the tab is open
function hear(m: MapSnapshot | MapUpdate) {
  offset = Math.min(offset ?? Infinity, Date.now() - m.now);
  if (m.t === "all") {
    if (all && all.started !== m.started) {
      say("The server has restarted. Reload this page to follow it.");
      source?.close();
      return;
    }
    all = m;
    index();
    m.count.forEach((n, id) => {
      if (n) total.set(id, { n, last: here(m.last[id]) });
    });
    draw();
    say("");
    $("f-body").hidden = false;
  } else {
    const known = all.files;
    const { t, now, ran, ...news } = m;
    Object.assign(all, news);
    if (m.fns) index();
    if (m.fns || ((m.opened || m.programs) && mainOnes().length !== drawn)) draw();
    if (
      m.files &&
      Object.keys(m.files).some((p) => !known[p] && !nodes.has(p) && !p.startsWith("/"))
    ) {
      source?.close();
      return listen();
    } // a file that wasn't on the map yet
    if (ran) {
      fold(ran, true);
      follow(ran, true);
    }
  }
  tick();
}
function tick() {
  if (!all || !eyes) return;
  const ran = eyes.take();
  fold(ran);
  follow(ran);
  paintAll();
}
function say(text: string) {
  $("f-say").textContent = text;
  $("f-say").hidden = !text;
}
function listen() {
  source = new EventSource("/codemap/live");
  source.onmessage = (e) => hear(JSON.parse(e.data));
  source.onerror = () =>
    say(all ? "Lost the server. Trying again…" : "The code map is switched off on this server.");
}
let timer: ReturnType<typeof setInterval> | undefined;
export function filesTab(open: boolean) {
  if (!open || document.hidden) {
    source?.close();
    source = undefined;
    clearInterval(timer);
    timer = undefined;
    return;
  }
  if (!eyes) return say("The code map is switched off on this server.");
  if (source) return;
  listen();
  timer = setInterval(tick, 500);
}
document.addEventListener("visibilitychange", () =>
  filesTab(document.body.dataset.tab === "files"),
);
