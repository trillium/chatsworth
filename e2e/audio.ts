// Speech for the tests, made once with the page's own voice and kept in e2e/audio, which git ignores.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";
import { config } from "../src/server/config.ts";
import { localSpeechServer } from "../src/speech/server.ts";
import { downsampler } from "../src/speech/words.ts";

const RATE = 16000;
const FOLDER = fileURLToPath(new URL("./audio/", import.meta.url));
const PHRASES: Record<string, string> = {
  question: "What is a good name for a small gray cat?",
  long: "Tell me three facts about the moon, one after the other.",
  next: "Go next.",
  previous: "Go previous.",
  repeat: "Repeat that.",
  timing: "How fast was that?",
  strict: "Commands only.",
  claude: "Switch to Claude.",
  suggestion: "I suggest larger buttons on the page.",
  more: "And the text too.",
  scratch: "Scratch that.",
  end: "End the call.",
};

// 16-bit mono sound with the 44-byte header that makes it a WAV file.
function wav(pcm: Buffer) {
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + pcm.length, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([head, pcm]);
}
const silence = (seconds: number) => Buffer.alloc(RATE * 2 * seconds);

function speak(socket: WebSocket, id: string, text: string) {
  return new Promise<Buffer>((resolve, reject) => {
    const pieces: Buffer[] = [];
    let resample = (pcm: Buffer) => pcm;
    const heard = (data: Buffer, binary: boolean) => {
      if (binary) return pieces.push(resample(data.subarray(1 + data[0])));
      const message = JSON.parse(String(data));
      if (message.type === "start") resample = downsampler(message.sampleRate, RATE);
      if (message.type === "error") reject(new Error(message.message));
      if (message.type !== "done") return;
      socket.off("message", heard);
      resolve(Buffer.concat(pieces));
    };
    socket.on("message", heard);
    socket.send(JSON.stringify({ type: "speak", id, text, voice: "supertonic-F2" }));
  });
}

export const wavOf = (name: string) => `${FOLDER}${name}.wav`;

export async function makeAudio() {
  const missing = Object.entries(PHRASES).filter(([name]) => !existsSync(wavOf(name)));
  if (!missing.length) return;
  mkdirSync(FOLDER, { recursive: true });
  const server = localSpeechServer({ folder: config.speech, env: () => process.env });
  const { url, token } = await server.ready();
  const headers = { Authorization: `Bearer ${token}` };
  const socket = new WebSocket(`${url.replace(/^http/, "ws")}/speak/stream`, { headers });
  await new Promise((resolve, reject) => {
    socket.once("message", resolve);
    socket.once("error", reject);
  });
  for (const [name, text] of missing) {
    const pcm = await speak(socket, name, text);
    // What a browser's stand-in microphone plays: a wait, the words, and quiet.
    writeFileSync(wavOf(`mic-${name}`), wav(Buffer.concat([silence(8), pcm, silence(3)])));
    writeFileSync(wavOf(name), wav(pcm));
  }
  socket.close();
  server.close();
}
