// Speech for the tests, made once with the page's own voice and kept in e2e/audio, which git ignores.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";
import { config } from "../backend/bun/config.ts";
import { localSpeechServer } from "../backend/bun/speech/server.ts";
import { downsampler } from "../backend/bun/speech/words.ts";
import { wav } from "../backend/bun/wav.ts";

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
  hostedOn: "Allow hosted models.",
  hostedOff: "Stop hosted models.",
  suggestion: "I suggest larger buttons on the page.",
  more: "And the text too.",
  scratch: "Scratch that.",
  end: "Hang up.",
  tasks: "Read my tasks.",
  inside: "Tell me more.",
  list: "Back to the list.",
  base: "Agent base.",
  smart: "Agent smart search cat.",
  context: "Agent smart context two.",
  look: "Look in the log for a cat.",
  commands: "Agent commands.",
  search: "Agent search cat.",
  topics: "Agent topics.",
  sample: "Sample the pop sound.",
  pops: "Pop. Pop. Pop. Pop. Pop. Pop.",
  enough: "Stop sampling.",
  playback: "Play that sample.",
  slide: "Next slide.",
  back: "Previous slide.",
  out: "Zoom out.",
  in: "Zoom in.",
  sounds: "Show sounds.",
  steps: "Show steps.",
  map: "Show map.",
};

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

/** A room that is never quite quiet, with the pops in it again and again: a microphone's sound for a round. */
function makeRoom() {
  if (existsSync(wavOf("mic-room"))) return;
  const pops = readFileSync(wavOf("pops")).subarray(44);
  const room = Buffer.alloc(RATE * 2 * 90);
  for (let i = 0; i < room.length; i += 2)
    room.writeInt16LE(Math.round((Math.random() - 0.5) * 50), i);
  for (let at = 0; at + pops.length < room.length; at += pops.length + RATE)
    for (let i = 0; i < pops.length; i += 2)
      room.writeInt16LE(room.readInt16LE(at + i) + pops.readInt16LE(i), at + i);
  writeFileSync(wavOf("mic-room"), wav(room));
}

export async function makeAudio() {
  await makeWords();
  makeRoom();
}
async function makeWords() {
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
