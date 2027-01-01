// Your picks: who answers, its model, how you are heard, the voices and the instructions. The server keeps them, so
// every page shows the same, and a call that another app holds begins with them.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type WebSocket from "ws";
import type { Picks, PicksMessage } from "../../contract/messages.ts";
import { config } from "./config.ts";

export type Given = { [K in keyof Picks]?: unknown };

/** The same words the page shows before the server has answered. */
export const INSTRUCTIONS =
  "You are on a voice call. Your reply is read aloud exactly as written, so answer in short spoken sentences, with no lists, links or markup. You have no tools and cannot see the person's files; say so if asked.";
const ANSWERERS = ["claude", "base", "local", "tiny", "mate", "echo", "strict"] as const;

/** The picks, from whatever was kept or sent. */
export function picksFrom(given: Given): Picks {
  const { talk, rule } = (given.voices ?? {}) as { talk?: unknown; rule?: unknown };
  const voice = (name: unknown, or: string) => (/^[MF][1-5]$/.test(String(name)) ? `${name}` : or);
  const models: Picks["models"] = {};
  for (const brain of ["claude", "local", "tiny"] as const) {
    const model = (given.models as Record<string, unknown> | undefined)?.[brain];
    if (typeof model === "string" && model) models[brain] = model.slice(0, 100);
  }
  const brain = ANSWERERS.find((name) => name === given.brain);
  return {
    ...(brain && { brain }), // none picked yet: a page's own call asks Claude while hosted models are on, and a local model while they are off; an app's call its first mate
    models,
    hosted: given.hosted === true,
    listen: given.listen === "clicks" ? "clicks" : "open",
    boost: [1, 2, 4, 8].find((n) => n === given.boost) ?? 1,
    voices: { talk: voice(talk, "F1"), rule: voice(rule, "M1") },
    instructions:
      typeof given.instructions === "string" ? given.instructions.slice(0, 4000) : INSTRUCTIONS,
  };
}
export function picks() {
  try {
    return picksFrom(JSON.parse(readFileSync(config.picks, "utf8")));
  } catch {
    return picksFrom({}); // none kept yet
  }
}
/** A change names only what changed. */
export function changed(before: Picks, change: Given): Picks {
  const models = { ...before.models, ...(change.models as object | undefined) };
  return picksFrom({ ...before, ...change, models });
}
function keep(change: Given) {
  mkdirSync(dirname(config.picks), { recursive: true });
  writeFileSync(config.picks, `${JSON.stringify(changed(picks(), change), null, 2)}\n`);
}

const listeners = new Set<(now: Picks) => void>();
/** Hears each change, from any page or call, once it is kept. Returns what stops it. */
export function onPicks(listener: (now: Picks) => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const pages = new Set<WebSocket>(); // every open page, in a call or not
/** Keeps a change made anywhere, and tells every page and every listener. */
export function update(change: Given) {
  keep(change);
  const now = picks();
  for (const each of pages) tell(each);
  for (const listener of listeners) listener(now);
}
const tell = (page: WebSocket) => {
  const message: PicksMessage = { t: "picks", picks: picks() };
  if (page.readyState === 1) page.send(JSON.stringify(message));
};

/** A page that shows the picks, and may change them. Each change reaches every page. */
export function share(page: WebSocket) {
  pages.add(page);
  tell(page);
  page.on("error", () => {});
  page.on("close", () => pages.delete(page));
  page.on("message", (data) => {
    let m: { t?: string; picks?: Given } | undefined;
    try {
      m = JSON.parse(String(data));
    } catch {
      return;
    }
    if (m?.t !== "picks" || !m.picks) return;
    update(m.picks);
  });
}
