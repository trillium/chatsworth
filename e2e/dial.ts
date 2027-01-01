// A call with no browser: sends sound as a microphone does, and waits for what the server says.
import { readFileSync } from "node:fs";
import WebSocket from "ws";
import type { Answerer, Packet, Stage, ToPage, ToServer } from "../contract/messages.ts";
import { wavOf } from "./audio.ts";

const PIECE = 3200; // a tenth of a second
const soundOf = (name: string) => readFileSync(wavOf(name)).subarray(44);

export const isPacket = (m: ToPage): m is Packet => m.t === "packet" && !m.live;
const told = (seen: ToPage[]) =>
  seen
    .filter(isPacket)
    .slice(-5)
    .map((m) => `${m.title}: ${m.text ?? ""}`)
    .join(" | ");

/** `room` is how loud the room is between words. With none, the microphone gives no sound at all. */
export async function dial(
  url: string,
  brain: Answerer,
  model?: string,
  chat?: string,
  room = 0,
  listen?: "clicks",
) {
  const socket = new WebSocket(`${url.replace(/^http/, "ws")}call`);
  const seen: ToPage[] = [];
  const waiting = new Set<() => void>();
  let queue: Buffer = Buffer.alloc(0);
  const sent: Buffer[] = [];
  let sound = 0;
  let from = 0;
  const send = (m: ToServer) => socket.send(JSON.stringify(m));
  socket.on("message", (data: Buffer, binary) => {
    if (binary) {
      sound += data.length;
      return;
    }
    seen.push(JSON.parse(String(data)));
    for (const look of waiting) look();
  });
  // The next message that fits, after the last one asked for.
  const until = (what: string, fits: (m: ToPage) => boolean, seconds = 40) =>
    new Promise<ToPage>((resolve, reject) => {
      const late = () => reject(new Error(`no ${what}, after ${told(seen)}`));
      const timer = setTimeout(late, seconds * 1000);
      const look = () => {
        const i = seen.findIndex((m, n) => n >= from && fits(m));
        if (i < 0) return;
        from = i + 1;
        clearTimeout(timer);
        waiting.delete(look);
        resolve(seen[i]);
      };
      waiting.add(look);
      look();
    });
  await new Promise<void>((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  const instructions = "You are on a voice call. Answer in short spoken sentences.";
  send({ t: "start", brain, model, instructions, chat, listen });
  await until("ready", (m) => m.t === "ready", 120);
  const feed = setInterval(() => {
    const piece = Buffer.alloc(PIECE);
    queue.copy(piece, 0, 0, PIECE);
    // Over the words as well, as a microphone hears them: made speech has no sound at all in its pauses.
    for (let i = 0; room && i < PIECE; i += 2) {
      const loud = piece.readInt16LE(i) + (Math.random() - 0.5) * 2 * room;
      piece.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(loud))), i);
    }
    queue = queue.subarray(PIECE);
    sent.push(piece);
    socket.send(piece);
  }, 100);
  return {
    seen,
    /** All that the microphone gave so far. */
    sent: () => Buffer.concat(sent),
    until,
    packet: async (stage: Stage, seconds?: number) =>
      (await until(stage, (m) => isPacket(m) && m.stage === stage, seconds)) as Packet,
    say: (name: string) => {
      queue = Buffer.concat([queue, soundOf(name)]);
    },
    send,
    tap: (i: number) => send({ t: "go", i }),
    pause: (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000)),
    seconds: () => sound / 48000,
    hangUp: () => {
      clearInterval(feed);
      socket.close();
    },
  };
}
