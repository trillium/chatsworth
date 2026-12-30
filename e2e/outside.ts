// A stand-in for an app that holds a call, and for a page that watches one.
import { readFileSync } from "node:fs";
import WebSocket from "ws";
import type { FromApp, ToApp, ToPage, ToServer, ToWatcher } from "../contract/messages.ts";
import { wavOf } from "./audio.ts";

const PIECE = 3200; // a tenth of a second

/** What came, and a wait for the next one that fits, after the last one asked for. */
function inbox<M>() {
  const seen: M[] = [];
  const looks = new Set<() => void>();
  let from = 0;
  return {
    seen,
    add(m: M) {
      seen.push(m);
      for (const look of looks) look();
    },
    next: <T extends M>(what: string, fits: (m: M) => m is T) =>
      new Promise<T>((resolve, reject) => {
        const late = () => reject(new Error(`no ${what}, after ${JSON.stringify(seen.at(-1))}`));
        const timer = setTimeout(late, 40_000);
        const look = () => {
          const i = seen.findIndex((m, n) => n >= from && fits(m));
          if (i < 0) return;
          from = i + 1;
          clearTimeout(timer);
          looks.delete(look);
          resolve(seen[i] as T);
        };
        looks.add(look);
        look();
      }),
  };
}

async function open(url: string, path: string) {
  const socket = new WebSocket(`${url.replace(/^http/, "ws")}${path}`);
  await new Promise<void>((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  return socket;
}

type Told<T extends ToApp["type"]> = Extract<ToApp, { type: T }>;

export async function holdCall(url: string) {
  const socket = await open(url, "outside");
  const { seen: told, add, next } = inbox<ToApp>();
  let sound = 0;
  let queue: Buffer = Buffer.alloc(0);
  socket.on("message", (data: Buffer, binary) => {
    if (binary) sound += data.length;
    else add(JSON.parse(String(data)));
  });
  const send = (m: FromApp) => socket.send(JSON.stringify(m));
  const until = <T extends ToApp["type"]>(type: T, words?: RegExp) =>
    next(
      `${type} ${words ?? ""}`,
      (m): m is Told<T> => m.type === type && (!words || ("text" in m && words.test(m.text))),
    );
  send({ type: "start", version: 1 });
  const { filter } = await until("ready");
  const feed = setInterval(() => {
    const piece = Buffer.alloc(PIECE);
    queue.copy(piece, 0, 0, PIECE);
    queue = queue.subarray(PIECE);
    if (socket.readyState === 1) socket.send(piece);
  }, 100);
  socket.on("close", () => clearInterval(feed));
  return {
    filter,
    told,
    until,
    send,
    say(name: string) {
      queue = Buffer.concat([queue, readFileSync(wavOf(name)).subarray(44)]);
    },
    pause: (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000)),
    seconds: () => sound / 48000,
    hangUp: () => socket.close(),
  };
}

type Seen<T extends ToWatcher["t"]> = Extract<ToWatcher, { t: T }>;

holdCall.watch = async (url: string) => {
  const { add, next } = inbox<ToWatcher | ToPage>();
  const socket = await open(url, "watch");
  socket.on("message", (data) => add(JSON.parse(String(data))));
  return {
    until: <T extends ToWatcher["t"]>(t: T, fits: (m: Seen<T>) => boolean = () => true) =>
      next(t, (m): m is Seen<T> => m.t === t && fits(m as Seen<T>)),
    send: (m: ToServer | { t: "settings"; settings: unknown }) => socket.send(JSON.stringify(m)),
    close: () => socket.close(),
  };
};
