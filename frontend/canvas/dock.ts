// The controls at the bottom: moving, the call, the sections, and the tray with your picks.
import { isMap, step, zoomIn, zoomOut } from "./deck.ts";
import { all, at, follow, textOf, write } from "./watch.ts";

const tray = at("tray");
const who = at("who");
const select = (id: string) => at<HTMLSelectElement>(id);
const NAMES: Record<string, string> = { strict: "Commands", echo: "Echo" };
const nameOf = (option: HTMLOptionElement) => NAMES[option.value] ?? option.text;

function lift(open: boolean) {
  tray.hidden = !open;
  who.setAttribute("aria-expanded", String(open));
  if (open) tray.querySelector<HTMLElement>("[aria-pressed=true]")?.focus();
  else who.focus({ preventScroll: true });
}

function choose(id: string, value: string) {
  // During a call the switch acts at once, and the list only sets the next call.
  const strict = at("to-strict").getAttribute("aria-pressed") === "true";
  const back =
    value !== "strict" && strict && textOf("#to-brain") === textOf(`#brain [value=${value}]`);
  if (id === "brain" && value === "strict") at("to-strict").click();
  else if (id === "brain" && back) at("to-brain").click();
  else {
    select(id).value = value;
    select(id).dispatchEvent(new Event("change"));
  }
  draw();
}

function draw() {
  for (const picks of all("#tray .picks")) {
    const id = picks.dataset.for ?? "";
    const from = select(id);
    const options = [...from.options];
    const known = all<HTMLButtonElement>("button", picks);
    const same = known.map((b) => b.value).join() === options.map((o) => o.value).join();
    const buttons = same
      ? known
      : options.map((option) => {
          const b = document.createElement("button");
          Object.assign(b, { type: "button", value: option.value, textContent: nameOf(option) });
          b.onclick = () => choose(id, option.value);
          return b;
        });
    if (!same) picks.replaceChildren(...buttons);
    for (const b of buttons) {
      b.setAttribute("aria-pressed", String(b.value === from.value));
      b.disabled = from.disabled;
    }
  }
  const [now] = select("brain").selectedOptions;
  write(who.querySelector("span"), now ? nameOf(now) : "");
  at("who")
    .querySelector<HTMLElement>(".mark")
    ?.toggleAttribute("hidden", at("hosted-note").hidden);
}

export function connectDock() {
  at("back").onclick = () => step(-1);
  at("on").onclick = () => step(1);
  at("zoom").onclick = () => (isMap() ? zoomIn() : zoomOut());
  who.onclick = () => lift(true);
  at("tray-done").onclick = () => lift(false);
  tray.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    lift(false);
  });
  at("deck").addEventListener("pointerdown", () => {
    if (!tray.hidden) lift(false);
  });
  // The scripts of the call write to these whenever a pick changes, theirs or yours.
  follow(["to-brain", "to-strict", "model", "c-hint", "go", "hosted-note"], draw);
}
