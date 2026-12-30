// The Files tab: this page's real folder, lit up by what its code is doing.
// The server's side comes from /codemap/live, this device's side from codemap/browser.js. It does not count itself.
const PATHS = {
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
const WORD = {
  none: "Not loaded",
  unsure: "Can't tell",
  loaded: "Loaded",
  used: "Used",
  caught: "Error, handled",
  failed: "Failed",
};
const RANK = ["none", "unsure", "loaded", "used", "caught", "failed"];
const URLS = { "/": "index.html" };

const $ = (id) => document.getElementById(id);
const el = (tag, text, className) =>
  Object.assign(document.createElement(tag), {
    textContent: text ?? "",
    className: className ?? "",
  });
const icon = (name) => {
  const s = el("span", "", `icon i-${name}`);
  s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
  return s;
};
const ago = (t) => {
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  return s < 1
    ? "now"
    : s < 60
      ? `${s} s ago`
      : s < 3600
        ? `${Math.floor(s / 60)} min ago`
        : `${Math.floor(s / 3600)} h ago`;
};
const clock = (t) =>
  new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
const times = (n) => (n === 1 ? "once" : `${n.toLocaleString()} times`);

const eyes = globalThis.browserMap;
let source,
  all,
  offset,
  base = [],
  since = 0,
  sinceWords = "since the server started";
const lost = []; // when a turn failed, as the page itself reports it
const total = new Map(); // function -> { n, last }, in this device's time
const nodes = new Map(); // path -> { row, node, ... }
let openFile;

export function turnLost() {
  lost.push(Date.now());
}

// A new call starts the map afresh, whether or not the tab is open.
export async function callStarted() {
  if (!eyes) return;
  since = Date.now();
  sinceWords = "since this call started";
  fold(eyes.take());
  let theirs = [];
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

const here = (t) => t + (offset ?? 0); // the server's clock, in this device's time
function fold(ran, theirs) {
  for (const [id, n, , last] of ran) {
    const c = total.get(id) ?? { n: 0, last: 0 };
    c.n += n;
    c.last = theirs ? here(last) : last;
    total.set(id, c);
  }
}

// ---- what is known about one file
const byFile = new Map(); // path -> its functions
function index() {
  byFile.clear();
  all.fns.forEach((f, id) => {
    if (f.old) return;
    f.id = id;
    if (!byFile.has(f.file)) byFile.set(f.file, []);
    byFile.get(f.file).push(f);
  });
}
const ranSince = (id) => {
  const c = total.get(id);
  return c && c.last >= since ? Math.max(1, c.n - (base[id] ?? 0)) : 0;
};
const urlFile = (url) => `${all.page}/${URLS[url] ?? url.slice(1)}`;
function errorsNow() {
  const list = [
    ...all.errors.map((e) => ({ ...e, at: here(e.at), crash: e.crash })),
    ...(eyes?.errors ?? []).map((e) => {
      const by = e.catch === undefined ? undefined : all.catches?.[e.catch];
      return {
        ...e,
        by,
        from: e.origin ? { file: urlFile(e.origin.url), line: e.origin.line } : by,
      };
    }),
  ].filter((e) => e.at >= since && e.from);
  for (const when of lost) {
    const e = list.filter((x) => x.at <= when + 300 && x.at > when - 2000 && x.by).at(-1);
    if (e) e.lostTurn = true;
  }
  return list;
}
const fnAt = (file, line) =>
  (byFile.get(file) ?? [])
    .filter((f) => f.line <= line && f.end >= line)
    .sort((a, b) => a.end - a.line - (b.end - b.line))[0];

function look(path, errors) {
  const fns = byFile.get(path) ?? [],
    info = all.files[path],
    read = all.reads[path],
    held = all.opened[path];
  const name = path.startsWith(`${all.page}/`) ? path.slice(all.page.length + 1) : undefined;
  const url = name === "index.html" ? "/" : `/${name}`,
    fetched = name && eyes?.loaded.get(url),
    worklet = name && eyes?.worklets.get(url);
  const mine = errors.filter((e) => e.from.file === path);
  const given = all.programs.find((p) => p.given?.some((g) => path.startsWith(`${g}/`)));
  let last = 0,
    lastFn,
    used = 0;
  for (const f of fns) {
    const c = total.get(f.id);
    if (!ranSince(f.id)) continue;
    used++;
    if (c.last > last) {
      last = c.last;
      lastFn = f;
    }
  }
  if (worklet?.at >= since) {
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
const tiny = (n) => n.toLocaleString();
const size = (b) =>
  b < 1000
    ? `${b} bytes`
    : b < 1e6
      ? `${(b / 1000).toFixed(0)} KB`
      : b < 1e9
        ? `${(b / 1e6).toFixed(0)} MB`
        : `${(b / 1e9).toFixed(1)} GB`;
const filesIn = (node) => (node.children ? node.children.flatMap(filesIn) : [node.path]);

function drawNode(node, depth, open) {
  let label = node.name;
  while (node.children?.length === 1 && node.children[0].children) {
    node = node.children[0];
    label += `/${node.name}`;
  } // a folder that only holds a folder shares its line
  const row = el("button", "", `f-row${node.children ? " f-folder" : ""}`),
    n = { node, row, state: "" };
  row.type = "button";
  row.style.setProperty("--depth", depth);
  n.icon = el("span", "", "f-state");
  n.word = el("span", "", "vh");
  n.meta = el("span", "", "f-meta");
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
    inner.hidden = !open;
    row.setAttribute("aria-expanded", open);
    row.onclick = () => {
      inner.hidden = !inner.hidden;
      row.setAttribute("aria-expanded", !inner.hidden);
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
    row.onclick = () => showFile(node.path);
  }
  return box;
}
const touched = (node) =>
  filesIn(node).some(
    (p) =>
      all.files[p] ||
      all.reads[p] ||
      all.opened[p] ||
      all.programs.some((x) => x.given?.some((g) => p.startsWith(`${g}/`))),
  );
const mainOnes = () => all.tree.filter((n) => n.path === "src" || (n.children && touched(n)));
let drawn;
const openAtFirst = (node) => !/\/(codemap|models)$/.test(node.path);

function draw() {
  nodes.clear();
  const main = mainOnes(),
    rest = all.tree.filter((n) => !main.includes(n));
  drawn = main.length;
  main.sort((a, b) => (b.path === "src") - (a.path === "src"));
  $("f-tree").replaceChildren(
    ...main.map((n) => {
      const box = drawNode(n, 0, n.path !== "certs" && n.path !== "node_modules");
      if (n.path === "node_modules")
        box
          .querySelector(".f-inner")
          .prepend(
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

function put(n, state, hot, meta) {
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
  if (!all || !nodes.size) return;
  const errors = errorsNow(),
    looks = new Map(),
    tally = { none: 0, unsure: 0, loaded: 0, used: 0, caught: 0, failed: 0 };
  for (const [path, n] of nodes) {
    if (n.paths) continue;
    const l = look(path, errors),
      hot = Date.now() - l.last < 1000;
    looks.set(path, l);
    const bad = l.mine.at(-1);
    put(
      n,
      l.state,
      hot,
      bad
        ? `line ${bad.line ?? bad.from.line}`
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
      const c = total.get(id),
        on = ranSince(id) > 0;
      const now = `${on ? "on" : ""}${on && Date.now() - c.last < 1000 ? " hot" : ""}${l.mine.some((e) => fnAt(path, e.from.line)?.id === id) ? " bad" : ""}`;
      if (cell.className !== now) cell.className = now;
    }
  }
  for (const [path, n] of nodes) {
    if (!n.paths) continue;
    const inside = n.paths.map((p) => looks.get(p) ?? look(p, errors)),
      worst = RANK[Math.max(0, ...inside.map((l) => RANK.indexOf(l.state)))];
    if (path !== "(rest)")
      put(
        n,
        worst,
        inside.some((l) => Date.now() - l.last < 1000),
        `${inside.filter((l) => l.used).length} of ${inside.length} used`,
      );
    else put(n, worst, false, "");
  }
  const rest = new Set(nodes.get("(rest)").paths);
  for (const [path, l] of looks) if (!rest.has(path)) tally[l.state]++;
  for (const s of RANK) $(`n-${s}`).textContent = tally[s];
  $("f-since").textContent = `Used and errors count ${sinceWords}.`;
  paintPrograms();
  paintTrail();
  if (openFile) openFile();
}

// ---- the path just taken: files in the order they ran, newest first
const trail = [];
const place = (file) =>
  file.match(/.*node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1] ?? file.split("/").at(-1); // a package counts as one place
const often = new Map(); // function -> in how many of the last updates it ran
const steady = new Set();
function follow(ran, theirs) {
  for (const [id] of ran) often.set(id, Math.min(12, (often.get(id) ?? 0) + 2));
  for (const [id, n] of often) {
    if ((all.fns[id]?.side === "server") !== !!theirs) continue;
    if (n >= 8) steady.add(id);
    if (n <= 1) {
      often.delete(id);
      steady.delete(id);
    } else often.set(id, n - 1);
  }
  for (const [id, n, first] of ran) {
    const f = all.fns[id];
    if (!f || steady.has(id)) continue;
    const top = trail[0],
      at = theirs ? here(first) : first;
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
      const li = el("li"),
        names = [...t.names].reverse();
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
const CALLED = {
  claude: "Claude Code",
  "127.0.0.1:11434": "Ollama",
  ioreg: "ioreg (graphics load)",
  ps: "ps (processor load)",
  vm_stat: "vm_stat (memory)",
};
const called = (p) =>
  CALLED[p.name] ?? (p.name.startsWith("pi-speech") ? "Speech program" : p.name);
const bytes = (n) =>
  n < 1000 ? `${n} bytes` : n < 1e6 ? `${(n / 1000).toFixed(1)} KB` : `${(n / 1e6).toFixed(1)} MB`;
const programRows = new Map();
function lookProgram(p) {
  const at = here(p.at ?? 0),
    bad = p.failedAt && here(p.failedAt) >= since;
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
  const owner = (p) => all.programs.find((x) => x.listens?.includes(p.name));
  for (const p of all.programs) {
    let n = programRows.get(p.name);
    if (!n) {
      const row = el("button", "", "f-row");
      row.type = "button";
      row.style.setProperty("--depth", 0);
      n = {
        row,
        icon: el("span", "", "f-state"),
        word: el("span", "", "vh"),
        meta: el("span", "", "f-meta"),
        name: el("span", called(p), "f-name"),
      };
      row.append(n.icon, n.word, n.name, icon("hidden"), n.meta);
      row.onclick = () => showProgram(p.name);
      programRows.set(p.name, n);
      $("f-programs").append(row);
    }
    if (owner(p)) n.name.textContent = `${called(owner(p))}, over the network`;
    const l = lookProgram(p);
    put(
      n,
      l.state,
      Date.now() - l.at < 1000,
      p.failedAt && l.state !== "used"
        ? p.end
        : p.running.length
          ? `running · ${ago(l.at)}`
          : `${times(p.starts)} · ${ago(l.at)}`,
    );
  }
  $("f-programs-none").hidden = all.programs.length > 0;
}

// ---- one file, up close
const facts = (list) => {
  const dl = el("dl");
  for (const [k, v] of list) if (v !== undefined && v !== "") dl.append(el("dt", k), el("dd", v));
  return dl;
};
function sheet(title, state, fill) {
  $("file-title").replaceChildren(icon(state), el("span", title));
  $("file-title").className = `s-${state}`;
  $("file-body").replaceChildren(...fill);
  if (!$("file-sheet").open) $("file-sheet").showModal();
}
const LOADED = (l) =>
  [
    l.info && `Node on the server loaded its code at ${clock(here(l.info.at))}.`,
    !l.info && l.read && `The server read it, last at ${clock(here(l.read.at))}.`,
    l.fetched && `This device fetched it at ${clock(l.fetched)}.`,
    l.held && `The program ${l.held.by} has it open.`,
  ]
    .filter(Boolean)
    .join(" ");

async function showFile(path) {
  const about = el("p", "", "carried"),
    top = el("div"),
    list = el("ul", "", "f-fns"),
    rows = new Map(),
    name = path.split("/").at(-1);
  const paint = () => {
    const l = look(path, errorsNow()),
      n = nodes.get(path);
    top.replaceChildren(
      ...l.mine
        .slice(-5)
        .reverse()
        .map((e) => {
          const box = el("div", "", `box ${e.crash || e.lostTurn ? "s-failed" : "s-caught"}`),
            f = fnAt(path, e.from.line);
          box.append(
            el("b", `${e.kind}: ${e.message}`),
            el(
              "p",
              `${e.from.line ? `Came from line ${e.from.line}${f ? `, in ${f.name}` : ""}` : "Line not known"}, ${ago(e.at)}. ${e.crash ? `Nothing caught it${e.before ? ", and the server stopped" : ""}.` : `Caught by ${e.by.file.split("/").at(-1)}, line ${e.by.line}${e.by.inside ? `, in ${e.by.inside}` : ""}.`}${e.lostTurn ? " Your turn failed because of it." : ""}`,
              "small",
            ),
          );
          return box;
        }),
      facts([
        ["Now", WORD[l.state]],
        ["Last ran", l.last ? `${l.lastFn?.name ?? "its sound code"}, ${ago(l.last)}` : undefined],
        ["Functions that ran", l.fns.length ? `${l.used} of ${l.fns.length}` : undefined],
        ["Pieces of sound it sent", l.worklet ? tiny(l.worklet.n) : undefined],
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
        ["Size", n && size(n.node.size)],
      ]),
      el(
        "p",
        LOADED(l) ||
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
      const c = total.get(id),
        k = ranSince(id),
        bad = l.mine.find((e) => fnAt(path, e.from.line)?.id === id);
      put(
        r,
        bad ? (bad.crash || bad.lostTurn ? "failed" : "caught") : k ? "used" : "loaded",
        !!c && Date.now() - c.last < 1000,
        k ? `${times(k)}, ${ago(c.last)}` : "not run",
      );
    }
  };
  for (const f of [...(byFile.get(path) ?? [])].sort(
    (a, b) =>
      (ranSince(b.id) ? total.get(b.id).last : 0) - (ranSince(a.id) ? total.get(a.id).last : 0) ||
      a.line - b.line,
  )) {
    const row = el("li"),
      n = {
        row,
        icon: el("span", "", "f-state"),
        word: el("span", "", "vh"),
        meta: el("span", "", "f-meta"),
      };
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
  sheet(name, look(path, errorsNow()).state, [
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
function showProgram(name) {
  const box = el("div");
  openFile = () => {
    const p = all.programs.find((x) => x.name === name),
      l = lookProgram(p);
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
  const p = all.programs.find((x) => x.name === name);
  sheet(called(p), lookProgram(p).state, [
    box,
    el(
      "p",
      p.kind === "program"
        ? "The map can't see inside this program. Node says when it starts and ends, and its pipes count what goes in and out. Sound travels over the network, so it isn't in those counts."
        : "The map can't see what happens at the other end. Node says when the page asks, and what it got back.",
      "small",
    ),
  ]);
}
$("file-close").append(icon("close"));
$("file-close").onclick = () => $("file-sheet").close();
$("file-sheet").onclick = (e) => {
  if (e.target === $("file-sheet")) $("file-sheet").close();
};
$("file-sheet").onclose = () => {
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
function hear(m) {
  offset = Math.min(offset ?? Infinity, Date.now() - m.now);
  if (m.t === "all") {
    if (all && all.started !== m.started) {
      say("The server has restarted. Reload this page to follow it.");
      source.close();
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
    for (const k of ["files", "reads", "opened", "errors", "programs", "fns", "catches"])
      if (m[k]) all[k] = m[k];
    if (m.fns) index();
    if (m.fns || ((m.opened || m.programs) && mainOnes().length !== drawn)) draw();
    if (
      m.files &&
      Object.keys(m.files).some((p) => !known[p] && !nodes.has(p) && !p.startsWith("/"))
    ) {
      source.close();
      return listen();
    } // a file that wasn't on the map yet
    if (m.ran) {
      fold(m.ran, true);
      follow(m.ran, true);
    }
  }
  tick();
}
function tick() {
  if (!all) return;
  const ran = eyes.take();
  fold(ran);
  follow(ran);
  paintAll();
}
function say(text) {
  $("f-say").textContent = text;
  $("f-say").hidden = !text;
}
function listen() {
  source = new EventSource("/codemap/live");
  source.onmessage = (e) => hear(JSON.parse(e.data));
  source.onerror = () =>
    say(all ? "Lost the server. Trying again…" : "The code map is switched off on this server.");
}
let timer;
export function filesTab(open) {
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
