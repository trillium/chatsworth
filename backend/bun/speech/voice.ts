/**
 * A call's voice on this computer: pi-speech hears and speaks, and no model
 * sits between. Everything the person says goes out as `work`, and a reply is
 * said as it was written.
 *
 * From Infinitary, MIT, © 2026 Infinitary Labs, Inc.: `NOTICE.md`.
 */

import type { SpeechAddress } from "./server.ts";
import type { OpenSocket, Socket, VoiceEvents, VoiceSession } from "./session.ts";
import { downsampler, ECHO_TAIL_MS, isEcho, meaningful, spokenSentences } from "./words.ts";

const OUTPUT_RATE = 24_000;
const OPEN_MS = 20_000;
/** Silence after a reply, so that a player that drops the last of what it was sent drops none of the words. */
const TAIL = Buffer.alloc((OUTPUT_RATE * 2 * 400) / 1000);
/** How long after the voice an utterance may begin and still be the voice. */
const ECHO_START_MS = 300;
/** How many of the voice's last sentences an echo is compared with. */
const SAID_KEPT = 12;

type Sentence = { text: string; resample?: (pcm: Buffer) => Buffer };

/** A socket once the server said it is ready on it. */
function ready(socket: Socket): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => done(new Error("timeout")), OPEN_MS);
    const done = (error?: Error) => {
      clearTimeout(timer);
      socket.off("message", heard);
      if (error) reject(error);
      else resolve();
    };
    const heard = (data: unknown) => {
      if (parsed(data)?.type === "ready") done();
    };
    socket.on("message", heard);
    socket.once("error", (error: Error) => done(error));
    socket.once("close", () => done(new Error("the speech server closed the connection")));
  });
}

function parsed(data: unknown): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(String(data));
    return value && typeof value === "object" ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

export async function openLocalVoice(input: {
  server: SpeechAddress;
  events: VoiceEvents;
  open: OpenSocket;
  now?: () => number;
  /** Words that are never taken for the voice heard back, such as a command said over it. */
  keep?: (text: string) => boolean;
}): Promise<VoiceSession> {
  const { events } = input;
  const now = input.now ?? Date.now;
  const base = input.server.url.replace(/^http/, "ws");
  const headers = { Authorization: `Bearer ${input.server.token}` };
  const listen = input.open(`${base}/listen`, headers);
  const speak = input.open(`${base}/speak/stream`, headers);
  // Errors reach the call as a close; unheard, they would end this process.
  listen.on("error", () => {});
  speak.on("error", () => {});
  try {
    await Promise.all([ready(listen), ready(speak)]);
  } catch (error) {
    listen.close();
    speak.close();
    throw error;
  }

  const sentences = new Map<string, Sentence>();
  const said: string[] = [];
  /** Until when the browser still plays what it was sent. */
  let playsUntil = 0;
  /** Whether what is being heard now began while the voice could be heard. */
  let overVoice: boolean | undefined;
  let requests = 0;
  let asked = 0;
  let closed = false;

  const lost = () => {
    if (closed) return;
    closed = true;
    listen.close();
    speak.close();
    events.closed("provider-closed");
  };

  const request = (text: string) => events.work({ id: `local-${++requests}`, request: text });

  /** Stops what is being said and what waits to be. */
  const hush = () => {
    if (sentences.size > 0) speak.send(JSON.stringify({ type: "cancel" }));
    sentences.clear();
    playsUntil = 0;
    overVoice = undefined;
    events.cut();
  };

  const say = (reply: string) => {
    for (const text of spokenSentences(reply)) {
      const id = `s${++asked}`;
      sentences.set(id, { text });
      speak.send(JSON.stringify({ type: "speak", id, text }));
    }
  };

  listen.on("message", (data: unknown) => {
    if (closed) return;
    const message = parsed(data);
    if (message?.type === "speech_start") {
      overVoice = sentences.size > 0 || now() < playsUntil + ECHO_START_MS;
      return;
    }
    if (message?.type !== "final" || typeof message.text !== "string") return;
    const began = overVoice;
    overVoice = undefined;
    const text = message.text.trim();
    if (!meaningful(text)) return;
    const speaking = sentences.size > 0 || now() < playsUntil;
    // What began after the voice had stopped is not the voice. Where no start was told, the time it ended decides.
    const near = began ?? (speaking || now() < playsUntil + ECHO_TAIL_MS);
    if (near && !input.keep?.(text) && isEcho(text, said)) return;
    // Words, not a sound, talk over the voice.
    if (speaking) hush();
    events.heard(text);
    request(text);
  });

  speak.on("message", (data: Buffer, binary?: boolean) => {
    if (closed) return;
    if (binary) {
      const length = data[0] ?? 0;
      const sentence = sentences.get(data.subarray(1, 1 + length).toString());
      if (!sentence?.resample) return;
      const pcm = sentence.resample(data.subarray(1 + length));
      if (pcm.length === 0) return;
      playsUntil = Math.max(playsUntil, now()) + pcm.length / ((OUTPUT_RATE * 2) / 1000);
      events.audio(pcm);
      return;
    }
    const message = parsed(data);
    const id = typeof message?.id === "string" ? message.id : "";
    const sentence = sentences.get(id);
    if (!sentence) return;
    if (message?.type === "start" && typeof message.sampleRate === "number") {
      sentence.resample = downsampler(message.sampleRate, OUTPUT_RATE);
      said.push(sentence.text);
      said.splice(0, said.length - SAID_KEPT);
      events.said(`${sentence.text} `);
    } else if (message?.type === "done" || message?.type === "error") {
      sentences.delete(id);
      if (!sentences.size && sentence.resample) events.audio(TAIL);
    }
  });

  listen.once("close", lost);
  speak.once("close", lost);

  return {
    sendAudio(pcm) {
      if (!closed) listen.send(pcm);
    },
    sendResult(_id, result, speakIt) {
      if (!closed && speakIt) say(result);
    },
    close() {
      if (closed) return;
      closed = true;
      listen.close();
      speak.close();
    },
  };
}
