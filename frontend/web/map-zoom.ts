// Moving over the Map view on the page with tabs: two fingers, a wheel or the buttons zoom, a drag moves, and a tap on a
// box goes inside it, where it shows more. The canvas has moves of its own, and does not load this.
import { $ } from "./dom.ts";

/** The part of the picture that is seen: its corner and its width. The height follows the shape of the screen. */
type Look = { x: number; y: number; w: number };
type Point = { x: number; y: number };

const place = $("map");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const CLOSE = 1.3; // pixels for each unit of the picture, from which a box shows what is in it
const SLOP = 8; // a tap may shake this much
let whole = { x: 0, y: 0, width: 1, height: 1 };
let look: Look = { x: 0, y: 0, w: 1 };
let fitted = true;
let moving = 0;

const shape = () => place.clientHeight / (place.clientWidth || 1);
/** Sees all of this, in the middle. */
function around(box: { x: number; y: number; width: number; height: number }): Look {
  const w = Math.max(box.width, box.height / (shape() || 1));
  return { x: box.x + (box.width - w) / 2, y: box.y + (box.height - w * shape()) / 2, w };
}
function show(next: Look) {
  look = next;
  const svg = place.querySelector("svg");
  svg?.setAttribute("viewBox", `${look.x} ${look.y} ${look.w} ${look.w * shape()}`);
  place.toggleAttribute("data-close", place.clientWidth / look.w > CLOSE);
  place.toggleAttribute("data-fitted", fitted);
}
function glide(to: Look, fit = false) {
  cancelAnimationFrame(moving);
  fitted = fit;
  if (calm.matches) return show(to);
  const from = look;
  const start = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / 320);
    const part = t * t * (3 - 2 * t);
    const mix = (a: number, b: number) => a + (b - a) * part;
    show({ x: mix(from.x, to.x), y: mix(from.y, to.y), w: mix(from.w, to.w) });
    if (t < 1) moving = requestAnimationFrame(step);
  };
  moving = requestAnimationFrame(step);
}
const fit = () => glide(around(whole), true);

/** Zooms, and keeps what is under this point of the screen where it is. */
function zoomed(by: number, point: Point): Look {
  const all = around(whole).w;
  const w = Math.max(all / 12, Math.min(all, look.w / by));
  const unit = look.w / place.clientWidth;
  const now = w / place.clientWidth;
  return { x: look.x + point.x * (unit - now), y: look.y + point.y * (unit - now), w };
}
const middle = (): Point => ({ x: place.clientWidth / 2, y: place.clientHeight / 2 });
$("map-fit").onclick = fit;
$("map-in").onclick = () => glide(zoomed(1.6, middle()));
$("map-out").onclick = () => {
  const next = zoomed(1 / 1.6, middle());
  if (next.w >= around(whole).w) fit();
  else glide(next);
};

place.addEventListener("drawn", () => {
  const svg = place.querySelector("svg");
  if (!svg) return;
  svg.removeAttribute("style"); // Mermaid's own width
  const { x, y, width, height } = svg.viewBox.baseVal;
  whole = { x, y, width, height };
  show(around(whole));
});
new ResizeObserver(() => {
  if (place.clientWidth) show(fitted ? around(whole) : look);
}).observe(place);

// ---- fingers, the mouse and the wheel
const fingers = new Map<number, Point>();
let start: Point = { x: 0, y: 0 };
let moved = false;
const spot = (e: MouseEvent): Point => {
  const edge = place.getBoundingClientRect();
  return { x: e.clientX - edge.left, y: e.clientY - edge.top };
};
const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) || 1;

place.addEventListener("pointerdown", (e) => {
  if (!fingers.size) {
    start = spot(e);
    moved = false;
  }
  fingers.set(e.pointerId, spot(e));
});
document.addEventListener("pointermove", (e) => {
  const was = fingers.get(e.pointerId);
  if (!was) return;
  const here = spot(e);
  const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
  moved ||= Boolean(other) || apart(here, start) > SLOP;
  if (!moved) return;
  cancelAnimationFrame(moving);
  fingers.set(e.pointerId, here);
  const unit = look.w / place.clientWidth / (other ? 2 : 1);
  fitted = false;
  const slid = {
    ...look,
    x: look.x - (here.x - was.x) * unit,
    y: look.y - (here.y - was.y) * unit,
  };
  show(slid);
  if (!other) return;
  show(
    zoomed(apart(here, other) / apart(was, other), {
      x: (here.x + other.x) / 2,
      y: (here.y + other.y) / 2,
    }),
  );
});
function lifted(e: PointerEvent) {
  if (!fingers.delete(e.pointerId) || fingers.size) return;
  if (moved && look.w >= around(whole).w * 0.97) fit(); // as far out as it goes: back to the middle
}
document.addEventListener("pointerup", lifted);
document.addEventListener("pointercancel", lifted);

place.addEventListener(
  "wheel",
  (e) => {
    if (!e.ctrlKey && !e.metaKey) return; // the page scrolls
    e.preventDefault();
    cancelAnimationFrame(moving);
    fitted = false;
    show(zoomed(Math.exp(-e.deltaY / 120), spot(e)));
  },
  { passive: false },
);
/** Goes inside the box that was tapped, and back out with a second tap or one beside it. */
place.addEventListener("click", (e) => {
  if (moved) return;
  const frame = (e.target as Element).closest(".node")?.querySelector(".frame");
  if (!frame || place.hasAttribute("data-close")) return fit();
  const [box, edge] = [frame.getBoundingClientRect(), place.getBoundingClientRect()];
  const unit = look.w / place.clientWidth;
  const EDGE = 12;
  glide(
    around({
      x: look.x + (box.left - edge.left) * unit - EDGE,
      y: look.y + (box.top - edge.top) * unit - EDGE,
      width: box.width * unit + 2 * EDGE,
      height: box.height * unit + 2 * EDGE,
    }),
  );
});
