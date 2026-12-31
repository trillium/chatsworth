// A slide whose content does not fit goes on over more pages, beside each other. The browser breaks them, as columns.
import { all } from "./watch.ts";

const shown = new WeakMap<HTMLElement, number>();
const long = (view: HTMLElement) => view.querySelector<HTMLElement>(".pages");

export function pagesOf(view: HTMLElement) {
  const inside = long(view);
  return inside ? Math.max(1, Math.round(inside.scrollWidth / view.clientWidth)) : 1;
}
export const pageOf = (view: HTMLElement) => shown.get(view) ?? 0;

/** Shows this page of a slide. `drag` is how far a finger has pulled it. */
export function turnTo(view: HTMLElement, page: number, drag = 0) {
  const to = Math.max(0, Math.min(pagesOf(view) - 1, page));
  shown.set(view, to);
  const inside = long(view);
  if (!inside) return;
  inside.classList.toggle("dragged", drag !== 0);
  inside.style.transform = `translateX(${drag - to * view.clientWidth}px)`;
}

/** The page of its slide that an element is on. */
export function pageWith(view: HTMLElement, node: Element) {
  const inside = long(view);
  if (!inside) return 0;
  const [start, here] = [inside.getBoundingClientRect(), node.getBoundingClientRect()];
  const scale = view.getBoundingClientRect().width / view.clientWidth;
  return Math.floor((here.left - start.left) / scale / view.clientWidth);
}

/** Counts each section's pages: "2 of 5". A section of one page needs no count. */
export function countPages(views: HTMLElement[]) {
  for (const section of new Set(views.map((v) => v.dataset.of))) {
    const mine = views.filter((v) => v.dataset.of === section);
    const sizes = mine.map(pagesOf);
    const total = sizes.reduce((a, b) => a + b);
    mine.forEach((view, i) => {
      if (pageOf(view) >= sizes[i]) turnTo(view, sizes[i] - 1);
      const n = sizes.slice(0, i).reduce((a, b) => a + b, 0) + pageOf(view) + 1;
      const text = total > 1 ? `${n} of ${total}` : "";
      const count = view.querySelector(".count");
      if (count && count.textContent !== text) count.textContent = text;
    });
  }
}

const LARGEST = 92;
const SMALLEST = 16;
/** Sets each headline as large as its room allows, with its words whole. */
export function fitHeadlines(inside: ParentNode) {
  for (const h of all(".headline", inside)) {
    if (!h.clientHeight) continue;
    const key = `${h.textContent} ${h.clientWidth} ${h.clientHeight}`;
    if (h.dataset.fits === key) continue;
    let [low, high] = [SMALLEST, LARGEST];
    while (low < high) {
      const size = Math.ceil((low + high) / 2);
      h.style.fontSize = `${size}px`;
      const fits = h.scrollHeight <= h.clientHeight + 1 && h.scrollWidth <= h.clientWidth + 1;
      if (fits) low = size;
      else high = size - 1;
    }
    h.style.fontSize = `${low}px`;
    h.dataset.fits = key;
  }
}
