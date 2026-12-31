// Lets what happens change how the page looks: rules of your own, like "when I cluck, flash purple".
// Anything in the page can say signal(name). A rule is a choice in Setup, kept in this browser. There are none at first.
import type { ToPage } from "../../contract/messages.ts";
import { $, el } from "./dom.ts";
import { recall, remember } from "./keep.ts";
import { roleOf } from "./sounds.ts";

const WHEN = {
  "sound-start": "Your start sound",
  "sound-stop": "Your stop sound",
  "sound-repeat": "Your repeat sound",
  "sound-almost": "A sound that was almost clear",
  listening: "It starts listening",
  heard: "It heard your words",
  command: "A command matched",
  missed: "No command matched",
  thinking: "The brain starts thinking",
  speaking: "The voice starts reading",
  failed: "Something failed",
};
export type Signal = keyof typeof WHEN;

const COLORS = {
  purple: "#a855f7",
  blue: "#3b82f6",
  green: "#22c55e",
  yellow: "#eab308",
  orange: "#f97316",
  red: "#ef4444",
  pink: "#ec4899",
};
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const cover = el("div", "", "pointer-events-none fixed inset-0 z-50 opacity-0");
document.body.append(cover);

// One effect is one entry here. More can be added without touching the rest.
const LOOKS = {
  flash: {
    name: "flash the page",
    show: (color: string) => fade({ background: color }, 0.55, 600),
  },
  edge: {
    name: "glow around the edge",
    show: (color: string) => fade({ boxShadow: `inset 0 0 48px 12px ${color}` }, 1, 1200),
  },
};
function fade(style: { background?: string; boxShadow?: string }, from: number, duration: number) {
  Object.assign(cover.style, { background: "", boxShadow: "" }, style);
  cover.animate([{ opacity: from }, { opacity: 0 }], { duration, easing: "ease-out" });
}

type Rule = { when: Signal; look: keyof typeof LOOKS; color: keyof typeof COLORS };
const FIRST: Rule = { when: "sound-start", look: "flash", color: "purple" };
let rules = recall<Rule[]>("effects", []);

let last = 0;
function show({ look, color }: Rule) {
  if (Date.now() - last < 400) return; // never more than three flashes a second, which can harm
  last = Date.now();
  LOOKS[calm.matches ? "edge" : look]?.show(COLORS[color]);
}
export function signal(name: Signal) {
  const rule = rules.find((r) => r.when === name);
  if (rule) show(rule);
}

/** The signal in what the server just said, if there is one. */
export function signalOf(m: ToPage): Signal | undefined {
  if (m.t === "noise") {
    const role = roleOf(m.name);
    return m.near ? "sound-almost" : role && `sound-${role}`;
  }
  if (m.t === "clicks") return m.state === "dictating" && !m.draft ? "listening" : undefined;
  if (m.t === "heard") return "heard";
  if (m.t === "sound") return "speaking";
  if (m.t !== "packet") return undefined;
  if (m.stage === "command" || m.stage === "missed" || m.stage === "failed") return m.stage;
  if (m.stage === "brain" && m.live) return "thinking";
}

// ---- the settings
function pick<K extends string>(
  names: Record<K, string>,
  now: K,
  label: string,
  set: (k: K) => void,
) {
  const box = el("select");
  box.setAttribute("aria-label", label);
  for (const [value, name] of Object.entries<string>(names)) box.append(new Option(name, value));
  box.value = now;
  box.onchange = () => {
    set(box.value as K);
    remember("effects", rules);
  };
  return box;
}
const press = (text: string, act: () => void) => {
  const b = el("button", text);
  b.type = "button";
  b.onclick = act;
  return b;
};
const same = <K extends string>(names: Record<K, unknown>) =>
  Object.fromEntries(Object.keys(names).map((k) => [k, k])) as Record<K, string>;
const lookNames = { flash: LOOKS.flash.name, edge: LOOKS.edge.name };

function draw() {
  remember("effects", rules);
  $("effects").replaceChildren(
    ...rules.map((rule) => {
      const row = el("div", "", "box bar");
      row.append(
        pick(WHEN, rule.when, "When", (when) => Object.assign(rule, { when })),
        pick(lookNames, rule.look, "Do", (look) => Object.assign(rule, { look })),
        pick(same(COLORS), rule.color, "Color", (color) => Object.assign(rule, { color })),
        press("Try", () => show(rule)),
        press("Remove", () => {
          rules = rules.filter((r) => r !== rule);
          draw();
        }),
      );
      return row;
    }),
  );
}
$("effects-add").onclick = () => {
  rules = [...rules, { ...FIRST }];
  draw();
};
draw();
