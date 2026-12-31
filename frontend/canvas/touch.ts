// What your fingers and the keyboard do on the canvas: one finger moves, two zoom, and a tap goes closer.
import { ACROSS, zoomAt } from "./camera.ts";
import {
  drawnNow,
  goTo,
  hold,
  home,
  slideAt,
  stand,
  stay,
  step,
  views,
  zoomIn,
  zoomOut,
  zoomTo,
} from "./deck.ts";
import { pageOf, pagesOf, pageWith, turnTo } from "./pages.ts";
import { at } from "./watch.ts";

const deck = at("deck");
type Point = { x: number; y: number };
const fingers = new Map<number, Point>();
let start: Point = { x: 0, y: 0 };
let moved = false;
let pinched = false;
const SLOP = 8; // a tap may shake this much
const FAR = 45; // and a swipe goes at least this far
const HANDS_OFF = "textarea, select, input";
const PRESSED = `button, a, label, summary, ${HANDS_OFF}`;
const PARTS = ".node, .headline, .band, li, tr, dt, dd, p, .box, pre";

const spot = (e: { clientX: number; clientY: number }): Point => {
  const edge = deck.getBoundingClientRect();
  return { x: e.clientX - edge.left, y: e.clientY - edge.top };
};
const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) || 1;
const page = () => pageOf(views[stand().now]);
/** Whether this pull turns a page of the slide, and does not move the canvas. */
function turning(pull: Point) {
  if (Math.abs(pull.x) <= Math.abs(pull.y)) return false;
  const next = page() - Math.sign(pull.x);
  return next >= 0 && next < pagesOf(views[stand().now]);
}
/** After two fingers: rests on whatever is closest to how far you zoomed. */
function rest() {
  const { camera, screen, slide } = stand();
  if (camera.z < 0.55 * Math.min(1, screen.w / slide.w)) return zoomOut(true);
  if (camera.z > 1.35) return stay();
  const there = slideAt(camera);
  goTo(there, pageOf(views[there]));
}

deck.addEventListener("pointerdown", (e) => {
  if ((e.target as Element).closest(HANDS_OFF)) return;
  if (!fingers.size) {
    moved = pinched = false;
    start = spot(e);
  }
  fingers.set(e.pointerId, spot(e));
});
document.addEventListener("pointermove", (e) => {
  const was = fingers.get(e.pointerId);
  if (!was) return;
  const here = spot(e);
  moved ||= apart(here, start) > SLOP || fingers.size > 1;
  if (!moved) return;
  const { level, now } = stand();
  const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
  fingers.set(e.pointerId, here);
  if (other) {
    if (!pinched) {
      turnTo(views[now], page());
      hold(drawnNow());
    }
    pinched = true;
    const middle = { x: (here.x + other.x) / 2, y: (here.y + other.y) / 2 };
    const { z } = stand().camera;
    hold(zoomAt(stand().camera, middle, (z * apart(here, other)) / apart(was, other)));
  }
  if (level === "view" && !pinched) {
    const pull = { x: here.x - start.x, y: here.y - start.y };
    const turns = turning(pull);
    turnTo(views[now], page(), turns ? pull.x : 0);
    const from = home();
    hold(turns ? from : { ...from, x: from.x - pull.x / from.z, y: from.y - pull.y / from.z });
    return;
  }
  const { camera } = stand();
  const share = camera.z * fingers.size;
  hold({
    ...camera,
    x: camera.x - (here.x - was.x) / share,
    y: camera.y - (here.y - was.y) / share,
  });
});
function lifted(e: PointerEvent) {
  if (!fingers.delete(e.pointerId) || fingers.size || !moved) return;
  if (pinched) return rest();
  const { level, now } = stand();
  if (level !== "view") return;
  const here = spot(e);
  const pull = { x: here.x - start.x, y: here.y - start.y };
  const flat = Math.abs(pull.x) > Math.abs(pull.y);
  if (Math.abs(flat ? pull.x : pull.y) < FAR || e.type === "pointercancel")
    return goTo(now, page());
  if (turning(pull)) return goTo(now, page() - Math.sign(pull.x));
  const next = now - (flat ? Math.sign(pull.x) : ACROSS * Math.sign(pull.y));
  const beside = !flat || Math.floor(next / ACROSS) === Math.floor(now / ACROSS);
  if (views[next] && beside) goTo(next, flat && next < now ? pagesOf(views[next]) - 1 : 0);
  else goTo(now, page());
}
document.addEventListener("pointerup", lifted);
document.addEventListener("pointercancel", lifted);

let calming: ReturnType<typeof setTimeout>;
// A trackpad's pinch comes as a wheel with Control held.
deck.addEventListener(
  "wheel",
  (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const { camera } = stand();
    hold(zoomAt(camera, spot(e), camera.z * Math.exp(-e.deltaY / 120)));
    clearTimeout(calming);
    calming = setTimeout(rest, 220);
  },
  { passive: false },
);

/** Something that a tap on a part you are close to opens. */
let opens: (part: Element) => boolean = () => false;
export const onOpen = (then: typeof opens) => {
  opens = then;
};
function tapped(e: MouseEvent) {
  const target = e.target as Element;
  const { level } = stand();
  const swipe = moved && e.detail > 0; // the end of a swipe is no tap
  if (swipe || level === "map") {
    e.preventDefault();
    e.stopPropagation();
  }
  if (swipe) return;
  if (level === "map") {
    const { x, y } = spot(e);
    const camera = drawnNow();
    const there = { x: camera.x + x / camera.z, y: camera.y + y / camera.z, z: 1 };
    return goTo(slideAt(there, { w: 0, h: 0 }));
  }
  if (target.closest(PRESSED)) return;
  if (level === "part") {
    if (!opens(target)) zoomIn();
    return;
  }
  const part = target.closest(PARTS);
  if (part && !getSelection()?.toString()) zoomTo(part);
}
deck.addEventListener("click", tapped, true);

// The keyboard: the arrows move, and a control on another page brings that page.
document.addEventListener("keydown", (e) => {
  const typing = (e.target as Element).closest?.(`${HANDS_OFF}, dialog`);
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
  const { now } = stand();
  if (e.key === "ArrowRight") step(1);
  if (e.key === "ArrowLeft") step(-1);
  if (e.key === "ArrowDown" && views[now + ACROSS]) goTo(now + ACROSS);
  if (e.key === "ArrowUp" && views[now - ACROSS]) goTo(now - ACROSS);
  if (e.key === "Escape") zoomOut();
});
deck.addEventListener("focusin", (e) => {
  const node = e.target as Element;
  const view = node.closest<HTMLElement>(".view");
  if (!view || view !== views[stand().now] || stand().level !== "view") return;
  const there = pageWith(view, node);
  if (there !== pageOf(view)) goTo(stand().now, there);
});
