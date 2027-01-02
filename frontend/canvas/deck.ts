// The canvas: its slides, the camera over them, and the moves that everything else asks for.
import { type Box, type Camera, drawn, everything, lookAt, nearest, placeOf } from "./camera.ts";
import { countPages, fitHeadlines, pageOf, pagesOf, turnTo } from "./pages.ts";
import { all, at } from "./watch.ts";

/** How close you are: all of the canvas, one slide, or one part of a slide. */
type Level = "map" | "view" | "part";

const deck = at("deck");
const world = at("world");
export const views = all(".view");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const WIDEST = 560; // on a wide screen a slide keeps the shape of a phone
let screen = { w: 1, h: 1 };
let slide = { w: 1, h: 1 };
let camera: Camera = { x: 0, y: 0, z: 1 };
let level: Level = "view";
let now = 0;
let moving: Animation | undefined;
let settled: (view: HTMLElement) => void = () => {};
/** Told of the slide you are at, each time that changes. */
export const onSettle = (then: typeof settled) => {
  settled = then;
};
export const current = () => views[now];
export const isMap = () => level === "map";
/** Where things stand, for a finger that is about to move them. */
export const stand = () => ({ camera, level, now, screen, slide });
/** The camera as it is drawn at this moment, also on its way somewhere. */
export function drawnNow(): Camera {
  const { a, e, f } = new DOMMatrix(getComputedStyle(world).transform);
  return { x: -e / a, y: -f / a, z: a };
}
/** Where the camera is while the canvas rests on the slide you are at. */
export const home = () => lookAt(placeOf(now, slide), screen, 1);
/** Moves the camera along with a finger. */
export function hold(to: Camera) {
  camera = to;
  moving?.cancel();
  world.style.transform = drawn(to);
}
/** The slide in the middle of a screen, or at one point of the canvas. */
export const slideAt = (from: Camera, size = screen) => nearest(from, size, views.length, slide);
/** Stays close to a part, wherever the fingers left it. */
export function stay() {
  now = slideAt(camera);
  see(camera, "part", 0);
  settled(views[now]);
}

function see(to: Camera, next: Level, ms = 420) {
  const from = getComputedStyle(world).transform;
  const far = Math.hypot(to.x - camera.x, to.y - camera.y) > 1.6 * slide.h;
  const both: Box = {
    x: Math.min(to.x, camera.x),
    y: Math.min(to.y, camera.y),
    w: Math.abs(to.x - camera.x) + screen.w,
    h: Math.abs(to.y - camera.y) + screen.h,
  };
  // A long way goes by way of a look at both ends, so that you see where you went.
  const over = far && level === "view" && next === "view" ? [lookAt(both, screen)] : [];
  camera = to;
  level = next;
  document.body.dataset.level = next;
  at("zoom").setAttribute("aria-label", next === "map" ? "Zoom in" : "Zoom out");
  views.forEach((view, i) => {
    view.inert = next === "map" || i !== now;
  });
  world.style.transform = drawn(to);
  moving?.cancel();
  if (calm.matches || !ms) return;
  const path = [{ transform: from }, ...[...over, to].map((c) => ({ transform: drawn(c) }))];
  moving = world.animate(path, { duration: over.length ? 800 : ms, easing: "ease-in-out" });
}

/** Goes to a slide, and to its first page unless told which. */
export function goTo(i: number, page = 0, ms?: number) {
  const to = Math.max(0, Math.min(views.length - 1, i));
  if (to !== now) turnTo(views[now], 0);
  now = to;
  turnTo(views[to], page);
  see(lookAt(placeOf(to, slide), screen, 1), "view", ms);
  countPages(views);
  settled(views[to]);
}
export const goToView = (id: string) => goTo(views.findIndex((v) => v.id === id));
export const goToSection = (name: string) => goTo(views.findIndex((v) => v.dataset.of === name));

/** The next page, or the next slide. */
export function step(by: 1 | -1) {
  if (level !== "view") return goTo(now, pageOf(views[now]));
  const page = pageOf(views[now]) + by;
  if (page >= 0 && page < pagesOf(views[now])) return goTo(now, page);
  const next = now + by;
  if (views[next]) goTo(next, by > 0 ? 0 : pagesOf(views[next]) - 1);
}
/** Out to the slide, and from there to all of them. A pinch goes there at once. */
export const zoomOut = (all = false) =>
  level === "part" && !all
    ? goTo(now, pageOf(views[now]))
    : see(lookAt(everything(views.length, slide), screen), "map", 560);
export const zoomIn = () => goTo(now, pageOf(views[now]));

/** Goes close to one part of the slide. */
export function zoomTo(node: Element) {
  const [part, whole] = [node.getBoundingClientRect(), views[now].getBoundingClientRect()];
  const scale = whole.width / slide.w;
  const place = placeOf(now, slide);
  const EDGE = 16;
  const box = {
    x: place.x + (part.left - whole.left) / scale - EDGE,
    y: place.y + (part.top - whole.top) / scale - EDGE,
    w: part.width / scale + 2 * EDGE,
    h: part.height / scale + 2 * EDGE,
  };
  see(lookAt(box, screen, node.closest("#map") ? 4 : 2.4), "part"); // a box of the map holds small words
}

/** Puts everything in its place, for the size the screen has now. */
export function layOut() {
  screen = { w: deck.clientWidth, h: deck.clientHeight };
  slide = { w: Math.min(screen.w, WIDEST), h: screen.h };
  views.forEach((view, i) => {
    const { x, y, w, h } = placeOf(i, slide);
    Object.assign(view.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
  });
  world.style.setProperty("--slide", `${slide.w}px`);
  for (const name of all(".sec")) {
    const place = placeOf(
      views.findIndex((v) => v.dataset.of === name.dataset.of),
      slide,
    );
    Object.assign(name.style, { left: `${place.x}px`, top: `${place.y - 128}px` });
  }
  refresh();
  if (level === "map") see(lookAt(everything(views.length, slide), screen), "map", 0);
  else goTo(now, pageOf(views[now]), 0);
}
let soon = 0;
/** After something changed inside the slides. */
export function refresh() {
  cancelAnimationFrame(soon);
  soon = requestAnimationFrame(() => {
    fitHeadlines(world);
    countPages(views);
  });
}
for (const kind of ["load", "toggle"]) world.addEventListener(kind, refresh, true); // a fold that opens makes more pages
