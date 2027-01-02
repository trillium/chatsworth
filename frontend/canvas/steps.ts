// The steps of the reply on the front page, as a graph that fills a slide. Mermaid draws it.
import type { Mermaid } from "mermaid";
import { frontRow } from "./front.ts";
import { all, at, textOf } from "./watch.ts";

const LIBRARY = "/node_modules/mermaid/dist/mermaid.min.js";
let library: Promise<Mermaid> | undefined;
/** Fetched when the first graph is drawn, since it is large. */
const mermaid = () =>
  (library ??= new Promise((done, fail) => {
    const script = document.createElement("script");
    script.src = LIBRARY;
    script.onerror = () => {
      library = undefined;
      fail(new Error("Mermaid did not load"));
    };
    script.onload = () => {
      const made = (globalThis as unknown as { mermaid: Mermaid }).mermaid;
      const flowchart = {
        htmlLabels: false,
        rankSpacing: 26,
        nodeSpacing: 34,
        padding: 12,
        curve: "linear" as const,
      };
      made.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: "base",
        htmlLabels: false,
        flowchart,
        themeVariables: { fontFamily: "system-ui, sans-serif", fontSize: "17px" },
      });
      done(made);
    };
    document.head.append(script);
  }));

type Node = { id: string; stage?: string; label: string; shape?: "round" | "ask"; on: boolean };
type Link = [from: string, to: string, label?: string];

/** What the page shows for a stage of this row. */
function stageOf(row: HTMLElement) {
  return (stage: string) => {
    const packet = row.querySelector<HTMLElement>(`.packet.${stage}`);
    if (!packet) return undefined;
    const title = (packet.getAttribute("aria-label") ?? "").replace(/, [\d.]+ m?s$/, "");
    return { title, name: textOf(".name", packet), time: textOf(".ms", packet) };
  };
}
const timed = (name: string, time?: string) => (time ? `${name}, ${time}` : name);

/** The graph of a row: the way it took, beside the one it did not. */
function graphOf(row: HTMLElement) {
  const stage = stageOf(row);
  const [mic, words, brain, sound] = ["mic", "words", "brain", "sound"].map(stage);
  const done = ["command", "noted", "missed"].find(stage) ?? "command";
  const did = stage(done);
  const other = brain ? undefined : did;
  const failed = stage("failed");
  const parts = all(".parts li:not(.small)", row).length;
  const waited = textOf(".total", row).match(/^[\d.]+ m?s/)?.[0];
  const heard = stage("played") ?? sound;
  const nodes: Node[] = [
    { id: "mic", stage: "mic", label: timed("You spoke", mic?.time), shape: "round", on: true },
    { id: "words", stage: "words", label: timed("Words", words?.time), on: Boolean(words) },
  ];
  const links: Link[] = [["mic", "words"]];
  const dropped = stage("dropped");
  if (dropped) {
    nodes.push({ id: "end", stage: "dropped", label: "Dropped", shape: "round", on: true });
    links.push(["words", "end"]);
    return { nodes, links };
  }
  nodes.push(
    { id: "ask", label: "A command?", shape: "ask", on: Boolean(brain ?? did) },
    { id: "did", stage: done, label: other?.title ?? "Run it, no model", on: Boolean(other) },
    {
      id: "brain",
      stage: "brain",
      label: timed(brain?.name ?? "Thinking", brain?.time),
      on: Boolean(brain),
    },
    {
      id: "reply",
      stage: failed ? "failed" : "reply",
      label: failed ? "It failed" : parts > 1 ? `Reply in ${parts} parts` : "Reply",
      on: Boolean(failed ?? stage("reply")) || Boolean(brain && parts),
    },
    { id: "voice", stage: "sound", label: timed("Voice", sound?.time), on: Boolean(sound) },
    {
      id: "played",
      stage: "played",
      label: waited ? `You hear it at ${waited}` : "You hear it",
      shape: "round",
      on: Boolean(heard),
    },
  );
  links.push(["words", "ask"], ["ask", "did", "Yes"], ["ask", "brain", "No"], ["brain", "reply"]);
  links.push(["did", "voice"], ["reply", "voice"], ["voice", "played"]);
  return { nodes, links };
}

const SHAPES = { round: ['(["', '"])'], ask: ['{"', '"}'], plain: ['["', '"]'] };
const safe = (text: string) => text.replace(/[^\p{L}\p{N} .,:?'’-]/gu, "").slice(0, 26);
function sourceOf({ nodes, links }: ReturnType<typeof graphOf>, row: HTMLElement) {
  const slowest = row.querySelector(".slowest");
  const live = row.querySelector(".packet.live");
  const has = (node: Node, packet: Element | null) =>
    node.stage && packet?.classList.contains(node.stage);
  const lines = nodes.map((node) => {
    const [open, close] = SHAPES[node.shape ?? "plain"];
    const looks = !node.on ? "off" : has(node, live) ? "live" : has(node, slowest) ? "slow" : "";
    return `${node.id}${open}${safe(node.label)}${close}${looks && `:::${looks}`}`;
  });
  const on = new Set(nodes.filter((n) => n.on).map((n) => n.id));
  const off = links.flatMap(([a, b], i) => (on.has(a) && on.has(b) ? [] : [i]));
  const drawn = links.map(([a, b, label]) => `${a} -->${label ? `|${label}|` : ""} ${b}`);
  if (off.length) drawn.push(`linkStyle ${off.join(",")} opacity:0.3`);
  return ["flowchart TD", ...lines, ...drawn].join("\n");
}

let shown = "";
let busy = false;
/** Draws the graph again, if it changed since. */
export async function drawSteps(then: () => void) {
  const row = frontRow();
  at("graph-none").hidden = Boolean(row);
  if (!row) {
    at("graph").replaceChildren();
    shown = "";
    return;
  }
  const source = sourceOf(graphOf(row), row);
  if (source === shown || busy) return;
  busy = true;
  try {
    const { svg } = await (await mermaid()).render("steps-graph", source);
    at("graph").innerHTML = svg; // Mermaid's own, in its strict mode, from labels cleaned above
    shown = source;
    then();
  } catch (error) {
    at("graph-none").hidden = false;
    at("graph-none").textContent = "The graph could not be drawn.";
    console.warn(error);
  } finally {
    busy = false;
  }
}

/** A step you tapped while close to it: opens what it carried. */
export function openStep(part: Element) {
  if (!at("graph").contains(part)) return false;
  const id = part.closest(".node")?.id.match(/flowchart-(\w+)-/)?.[1];
  const row = frontRow();
  if (!id || !row) return false;
  const stage = graphOf(row).nodes.find((node) => node.id === id)?.stage;
  const packet = stage && row.querySelector<HTMLElement>(`.packet.${stage}`);
  if (!packet) return false;
  packet.click();
  return true;
}

const KEY = "chatsworth:steps";
/** The setting that shows the steps under every reply. They are off at first. */
export function stepsSetting(then: () => void) {
  const box = at<HTMLInputElement>("steps-on");
  const show = () => {
    document.body.toggleAttribute("data-steps", box.checked);
    then();
  };
  try {
    box.checked = localStorage.getItem(KEY) === "true";
  } catch {
    /* a private window */
  }
  box.onchange = () => {
    try {
      localStorage.setItem(KEY, String(box.checked));
    } catch {
      /* it lasts for this visit */
    }
    show();
  };
  show();
}
