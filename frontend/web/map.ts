// The Map view: the voice system as a live picture. Mermaid draws the boxes and lines of map-graph.ts once, and from then
// on this lights them up as a call goes, sends dots along the lines and fills in what each box did.
import type { Mermaid } from "mermaid";
import type { ToPage } from "../../contract/messages.ts";
import { $ } from "./dom.ts";
import { LADDER, PIECES, type Piece, SOURCE } from "./map-graph.ts";
import { fullness, type Move, makeMap } from "./map-state.ts";

const LIBRARY = "/node_modules/mermaid/dist/mermaid.min.js";
const TRIP = 600; // ms for a dot to go along a line
const state = makeMap();
const place = $("map");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
let seen = false; // whether the picture is on the screen
let drawing: Promise<void> | undefined;

// ---- Mermaid's picture, made ready to be written on

const draw = <K extends keyof SVGElementTagNameMap>(
  tag: K,
  into: Element,
  attributes: Record<string, string | number> = {},
  text = "",
): SVGElementTagNameMap[K] => {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  node.textContent = text;
  into.append(node);
  return node;
};

type Box = {
  node: SVGGElement;
  frame: SVGElement;
  /** What it does now, short enough to read from far. */
  far: SVGTextElement;
  /** The same in full, and what it did before. They show from close by. */
  near: SVGTextElement[];
  trail: SVGTextElement[];
  gauge?: { fill: SVGRectElement; text: SVGTextElement; wide: number };
};
const boxes = new Map<Piece, Box>();
const isRung = (id: Piece) => LADDER.some((rung) => rung.id === id);

function makeBox(id: Piece, node: SVGGElement): Box | undefined {
  const frame = node.querySelector<SVGGraphicsElement>(".label-container");
  const label = node.querySelector<SVGGElement>(".label");
  if (!frame || !label) return undefined;
  const { width, height } = frame.getBBox();
  const line = (height - 20) / 3;
  for (const row of label.querySelectorAll(".row"))
    if (/^[·\s]*$/.test(row.textContent)) row.remove();
  label.classList.add("far");
  frame.classList.add("frame");
  const rung = isRung(id);
  const far = draw("text", node, { class: "far now", y: rung ? 5 : line + 5 });
  const close = draw("g", node, { class: "near" });
  const name = label.textContent.replace(/(?<=[a-z])(?=matcher|actions|\()/g, " ");
  const left = 9 - width / 2;
  draw("text", close, { class: "title", x: left, y: 16 - height / 2 }, name);
  const rows = (kind: string, from: number, step: number, count: number) =>
    Array.from({ length: count }, (_, i) =>
      draw("text", close, { class: kind, x: left, y: from - height / 2 + i * step }),
    );
  const box: Box = {
    node,
    frame,
    far,
    near: rows("full", 29, 10.5, rung ? 2 : 3),
    trail: rows("trail", rung ? 51 : 62, 8.5, rung ? 2 : 4),
  };
  if (!rung) return box;
  const wide = width - 24;
  const bar = { x: -wide / 2, y: height / 2 - 14, height: 7, rx: 3.5 };
  const gauge = draw("g", node, { class: "gauge" });
  draw("rect", gauge, { class: "room", width: wide, ...bar });
  const fill = draw("rect", gauge, { class: "used", width: 0, ...bar });
  const text = draw("text", gauge, { y: height / 2 - 20 });
  return { ...box, gauge: { fill, text, wide } };
}

async function library() {
  if (!("mermaid" in globalThis))
    await new Promise<void>((done, fail) => {
      const script = document.createElement("script");
      script.src = LIBRARY;
      script.onload = () => done();
      script.onerror = () => fail(new Error("Mermaid did not load"));
      document.head.append(script);
    });
  return (globalThis as unknown as { mermaid: Mermaid }).mermaid;
}
// The sizes go with the text and not into `initialize`, which the canvas's graph of steps has its own of.
const SIZES = {
  theme: "base",
  htmlLabels: false,
  themeVariables: { fontFamily: "system-ui, sans-serif", fontSize: "24px" },
  flowchart: { htmlLabels: false, curve: "linear", nodeSpacing: 26, rankSpacing: 24, padding: 10 },
};

async function make() {
  try {
    const mermaid = await library();
    const text = `%%{init: ${JSON.stringify(SIZES)}}%%\n${SOURCE}`;
    const { svg } = await mermaid.render("voice-map", text);
    place.innerHTML = svg; // Mermaid's own, from the fixed text in map-graph.ts
    place.querySelector("style")?.remove(); // map.css says how it looks
    for (const id of PIECES) {
      const node = place.querySelector<SVGGElement>(`.node[id*="flowchart-${id}-"]`);
      const box = node && makeBox(id, node);
      if (box) boxes.set(id, box);
    }
    $("map-none").hidden = true;
    place.dispatchEvent(new Event("drawn"));
    paint();
  } catch (error) {
    drawing = undefined; // the next look tries again
    $("map-none").textContent = "The map could not be drawn.";
    console.warn(error);
  }
}

// ---- what the boxes say

const write = (node: Element | undefined, text: string) => {
  if (node && node.textContent !== text) node.textContent = text;
};
const short = (text: string, most: number) =>
  text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text;
/** Words in lines of at most this many letters. What does not fit is cut off. */
function wrap(text: string, most: number, lines: number) {
  const made: string[] = [""];
  for (const word of text.split(/\s+/)) {
    const line = made[made.length - 1];
    if (line && line.length + word.length >= most) made.push(word);
    else made[made.length - 1] = line ? `${line} ${word}` : word;
  }
  if (made.length > lines) made[lines - 1] = short(made.slice(lines - 1).join(" "), most);
  return made.slice(0, lines).map((line) => short(line, most));
}
const clock = (at: number) => new Date(at).toLocaleTimeString([], { timeStyle: "medium" });

let waiting = false;
let again: ReturnType<typeof setTimeout> | undefined;
function paint() {
  if (waiting || !seen) return;
  waiting = true;
  requestAnimationFrame(() => {
    waiting = false;
    clearTimeout(again);
    const wait = state.tick(Date.now());
    if (wait !== undefined) again = setTimeout(paint, wait + 20);
    for (const [id, box] of boxes) paintBox(id, box);
  });
}
function paintBox(id: Piece, box: Box) {
  const piece = state.pieces[id];
  for (const how of ["live", "warn", "off"] as const) box.node.classList.toggle(how, piece[how]);
  write(box.far, short(piece.now, 22));
  const full = wrap(piece.now, 37, box.near.length);
  box.near.forEach((row, i) => {
    write(row, full[i] ?? "");
  });
  box.trail.forEach((row, i) => {
    const did = piece.trail[i];
    write(row, did ? short(`${clock(did.at)}  ${did.text}`, 46) : "");
  });
  if (!box.gauge) return;
  const one = LADDER.find((rung) => rung.id === id);
  const gauge = one && state.gauges[one.id];
  const { text, share } = gauge ? fullness(gauge) : { text: "", share: 0 };
  write(box.gauge.text, text);
  box.gauge.fill.setAttribute("width", String(box.gauge.wide * (share ?? 0)));
  box.node.classList.toggle("filled", (share ?? 0) >= 0.8);
  const line = lineOf(["agent", id])?.path;
  line?.classList.toggle("on", Boolean(gauge));
  line?.classList.toggle("front", Boolean(gauge?.front) && !state.pieces.agent.off);
}

// ---- dots along the lines

/** The line between two boxes, whichever way Mermaid drew it. */
function lineOf([from, to]: Move) {
  const find = (a: Piece, b: Piece) =>
    place.querySelector<SVGPathElement>(`path[id$="L_${a}_${b}_0"]`);
  const path = find(from, to);
  const other = path ? undefined : find(to, from);
  return path ? { path, back: false } : other ? { path: other, back: true } : undefined;
}

type Dot = { dot: SVGCircleElement; path: SVGPathElement; back: boolean; to: Piece; from: number };
const dots = new Set<Dot>();
function arrive({ dot, path, to }: Dot) {
  dot.remove();
  if (![...dots].some((other) => other.path === path)) path.classList.remove("busy");
  boxes.get(to)?.frame.animate([{ strokeWidth: "9px" }, {}], { duration: 500 });
}
function step(now: number) {
  for (const one of dots) {
    const part = (now - one.from) / TRIP;
    if (part >= 1) {
      dots.delete(one);
      arrive(one);
      continue;
    }
    if (part < 0) continue; // it waits for the one before
    one.path.classList.add("busy");
    const long = one.path.getTotalLength();
    const { x, y } = one.path.getPointAtLength(long * (one.back ? 1 - part : part));
    one.dot.setAttribute("transform", `translate(${x} ${y})`);
    one.dot.toggleAttribute("hidden", calm.matches);
  }
  if (dots.size) requestAnimationFrame(step);
}
function send(moves: Move[]) {
  if (!seen || !boxes.size || document.hidden) return;
  const start = performance.now();
  moves.forEach((move, i) => {
    const line = lineOf(move);
    if (!line) return;
    const dot = draw("circle", line.path.parentElement ?? line.path, { class: "dot", r: 9 });
    dot.toggleAttribute("hidden", true);
    if (!dots.size) requestAnimationFrame(step);
    dots.add({ ...line, dot, to: move[1], from: start + i * TRIP * 0.7 });
  });
}

// ---- what app.ts tells it

/** Takes in what the server said. What happened before the page joined only fills the boxes. */
export function mapSees(m: ToPage & { ago?: number }) {
  const moves = state.take(m, Date.now() - (m.ago ?? 0));
  if (m.ago === undefined) send(moves);
  paint();
}
export function mapHears(level: number) {
  send(state.hears(level, Date.now()));
  paint();
}
export function mapPlays(on: boolean) {
  state.plays(on);
  paint();
}
export function mapListens(on: boolean) {
  state.listens(on);
  paint();
}
export function mapRests() {
  state.rest();
  paint();
}
export function clearMap() {
  state.clear();
  paint();
}

// Mermaid is large, so it is fetched once the picture first comes onto the screen.
new IntersectionObserver((entries) => {
  seen = entries.at(-1)?.isIntersecting ?? false;
  if (!seen) return;
  drawing ??= make();
  paint();
}).observe(place);
