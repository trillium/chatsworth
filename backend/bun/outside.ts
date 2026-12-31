// Calls that another app holds: its microphone and speaker, with every rule and brain here. docs/outside-calls.md says
// what the two tell each other. The page joins such a call to show it and to press its buttons, and carries no sound.
import { EventEmitter } from "node:events";
import type WebSocket from "ws";
import type { FromApp, ToApp, ToPage, ToServer, ToWatcher } from "../../contract/messages.ts";
import { toneFor } from "../../contract/tones.ts";
import { call } from "./call.ts";
import { config } from "./config.ts";
import { makePast } from "./past.ts";
import { picks } from "./picks.ts";
import { makeSound } from "./sound.ts";
import type { LocalSpeechServer } from "./speech/server.ts";

function read<T>(data: unknown): T | undefined {
  try {
    return JSON.parse(String(data));
  } catch {
    return undefined;
  }
}

type Held = { past: ReturnType<typeof makePast>; press(m: ToServer): void };
let current: Held | undefined; // the newest one
const pages = new Set<WebSocket>(); // every open page that is in no call of its own

const tell = (page: WebSocket, m: ToWatcher) => {
  if (page.readyState === 1) page.send(JSON.stringify(m));
};
const tellAll = (m: ToWatcher) => {
  for (const page of pages) tell(page, m);
};
function bring(page: WebSocket) {
  tell(page, { t: "joined", on: Boolean(current) });
  for (const m of current?.past.all() ?? []) tell(page, m);
}
function hold(next?: Held) {
  current = next;
  for (const page of pages) bring(page);
}

/** What a page that joined may do to the call. */
const MAY: ToServer["t"][] = ["stop", "strict", "use", "go", "press", "draft", "sample"];

/** A page that joins whichever call is on, and the next one as it begins. */
export function watch(page: WebSocket) {
  pages.add(page);
  bring(page);
  page.on("error", () => {});
  page.on("close", () => pages.delete(page)); // the call goes on
  page.on("message", (data) => {
    const m = read<ToServer>(data);
    if (m && MAY.includes(m.t)) current?.press(m);
  });
}

/** An app that holds a call. */
export function answer(app: WebSocket, speech: LocalSpeechServer) {
  let mine: ReturnType<typeof begin> | undefined;
  app.on("error", () => {});
  app.on("close", () => mine?.gone());
  app.on("message", (data, binary) => {
    if (binary) return mine?.hear(data as Buffer);
    const m = read<FromApp>(data);
    if (m?.type === "start") mine ??= begin(app, speech);
    if (m?.type === "result") mine?.result(m);
    if (m?.type === "earlier") mine?.late(m);
  });
}

const LEVEL = 3200; // samples in one reading of how loud the microphone is
const OPENING = 1000; // ms an app may take to open its speaker
type Result = Extract<FromApp, { type: "result" }>;

function begin(app: WebSocket, speech: LocalSpeechServer) {
  const { brain = "mate", models, listen, boost, voices, instructions } = picks();
  const past = makePast();
  const asked = new Map<string, (m: Result) => void>();
  const send = (m: ToApp) => {
    if (app.readyState === 1) app.send(JSON.stringify(m));
  };
  const sound = makeSound((pcm) => {
    if (app.readyState === 1) app.send(pcm);
  });
  let requests = 0;
  let failed = false;
  let ending = false;
  let sum = 0;
  let count = 0;

  // What a call tells its own page goes to the pages that joined, and the app is told what it needs of it.
  function show(m: ToPage) {
    if (m.t === "note" && m.kind === "error") failed = true;
    if (m.t === "ready") m.listen = listen;
    past.add(m);
    if (current === held) tellAll(m);
    // A filter made for speech can wipe a click out, so none is asked for where sounds are listened for.
    if (m.t === "ready") {
      const filter = listen !== "clicks" && !config.clicks.command.length;
      send({ type: "ready", filter });
    }
    if (m.t === "heard") send({ type: "heard", text: m.text });
    if (m.t === "cut") {
      sound.cut();
      send({ type: "cut" });
    }
    const tone = m.t === "tone" ? toneFor(m.kind) : undefined;
    if (tone === "more") sound.after(tone);
    // An app opens its speaker only once it is told that the call is ready.
    else if (tone === "begin") setTimeout(() => current === held && sound.tone(tone), OPENING);
    else if (tone) sound.tone(tone);
    if (m.t !== "ended" || ending) return;
    ending = true;
    if (failed || app.readyState !== 1) return app.close();
    // Hung up here: the app is told only after it has played the last words and the tone.
    sound.tone("end");
    sound.drained(() => {
      send({ type: "end" });
      app.close();
    });
  }

  // Stands where the page's own socket is in a call of its own.
  const line = Object.assign(new EventEmitter(), {
    send(data: string | Buffer) {
      if (typeof data === "string") show(JSON.parse(data));
      else sound.add(data);
    },
  });
  Object.defineProperty(line, "readyState", { get: () => app.readyState });
  const press = (m: ToServer) => {
    line.emit("message", JSON.stringify(m), false);
  };
  const held: Held = { past, press };
  hold(held);
  const { late } = call(line as unknown as WebSocket, speech, {
    ask: (request) =>
      new Promise((resolve) => {
        const id = `voice-${++requests}`;
        asked.set(id, resolve);
        send({ type: "work", id, request });
      }),
    said: (text) => send({ type: "said", text: `${text} ` }),
  });
  const model = brain === "strict" ? undefined : models[brain];
  press({ t: "start", brain, model, listen, boost, voices, instructions });

  return {
    late,
    hear(pcm: Buffer) {
      line.emit("message", pcm, true);
      for (let i = 0; i + 1 < pcm.length; i += 2) sum += (pcm.readInt16LE(i) / 32768) ** 2;
      count += pcm.length / 2;
      if (count < LEVEL) return;
      if (current === held) tellAll({ t: "level", level: Math.sqrt(sum / count) });
      sum = count = 0;
    },
    result(m: Result) {
      asked.get(m.id)?.(m);
      asked.delete(m.id);
    },
    gone() {
      line.emit("close");
      sound.close();
      if (current === held) hold();
    },
  };
}
