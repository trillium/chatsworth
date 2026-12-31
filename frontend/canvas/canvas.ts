// Turns the page's sections into slides on a canvas, and keeps them up to date. The call itself is in frontend/web/app.ts.
import type { Show } from "../../contract/messages.ts";
import {
  current,
  goToSection,
  goToView,
  isMap,
  layOut,
  onSettle,
  refresh,
  step,
  zoomIn,
  zoomOut,
} from "./deck.ts";
import { connectDock } from "./dock.ts";
import { showFront } from "./front.ts";
import { showHeadlines } from "./headlines.ts";
import { drawSteps, openStep, stepsSetting } from "./steps.ts";
import { onOpen } from "./touch.ts";
import { all, at, follow } from "./watch.ts";

connectDock();

// ---- the sections: a tab goes to its first slide, and a slide lights its tab
let quiet = false; // while a slide does the pressing
for (const tab of all<HTMLButtonElement>(".tabs button"))
  tab.addEventListener("click", () => {
    if (!quiet) goToSection(tab.dataset.tab ?? "flow");
  });
onSettle((view) => {
  if (document.body.dataset.tab !== view.dataset.of) {
    quiet = true;
    all<HTMLButtonElement>(".tabs button")
      .find((b) => b.dataset.tab === view.dataset.of)
      ?.click();
    quiet = false;
  }
  steps();
});

/** The graph is drawn only where it can be seen. */
function steps() {
  if (isMap() || current().id === "v-steps") void drawSteps(refresh);
}

// ---- words that move you
const GO: Partial<Record<Show, () => void>> = {
  next: () => step(1),
  previous: () => step(-1),
  out: () => zoomOut(true),
  in: zoomIn,
  steps: () => goToView("v-steps"),
};
document.addEventListener("show", (e) => {
  e.preventDefault();
  const where = (e as CustomEvent<Show>).detail;
  (GO[where] ?? (() => goToSection(where)))();
});

showFront(() => {
  steps();
  refresh();
});
showHeadlines(refresh);
stepsSetting(refresh);
onOpen(openStep);
at("zoom").addEventListener("click", steps);
follow(["world"], refresh, ["hidden", "open"]); // and not the sizes and places that are set here
new ResizeObserver(layOut).observe(at("deck"));
layOut();
goToSection(document.body.dataset.tab ?? "flow");
