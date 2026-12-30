/**
 * What a voice session tells its call and takes from it.
 *
 * From Infinitary, MIT, © 2026 Infinitary Labs, Inc.: `NOTICE.md`.
 */
import type { WebSocket } from "ws";

export type VoiceEvents = {
  /** A piece of the voice's speech: 24 kHz 16-bit mono. */
  audio(pcm: Buffer): void;
  /** The person talked over the voice: whatever still plays stops. */
  cut(): void;
  /** Words the person said. */
  heard(text: string): void;
  /** Words the voice said. */
  said(text: string): void;
  /** The same words again, as something to answer. */
  work(call: { id: string; request: string }): void;
  /** The speech server ended the session. */
  closed(how: string): void;
};

export type VoiceSession = {
  /** A piece of the person's speech: 16 kHz 16-bit mono. */
  sendAudio(pcm: Buffer): void;
  /** An answer to a request; `speak` false keeps it silent. */
  sendResult(id: string, result: string, speak: boolean): void;
  close(): void;
};

export type Socket = Pick<WebSocket, "send" | "close" | "readyState" | "on" | "once" | "off">;

/** Opens a socket; tests stand in their own. */
export type OpenSocket = (url: string, headers: Record<string, string>) => Socket;
