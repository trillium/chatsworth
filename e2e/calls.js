// Whole calls with no browser: speaks to the server and checks what comes back.
// node e2e/calls.js [echo] [parts] [strict] [notes] [tiny]
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import WebSocket from "ws";
import { makeAudio, wavOf } from "./audio.js";
import { startServer } from "./server.js";

const PIECE = 3200; // a tenth of a second
const soundOf = (name) => readFileSync(wavOf(name)).subarray(44);

const told = (seen) =>
  seen
    .filter((m) => m.t === "packet" && !m.live)
    .slice(-5)
    .map((m) => `${m.title}: ${m.text ?? ""}`)
    .join(" | ");

async function dial(url, brain, model) {
  const socket = new WebSocket(`${url.replace(/^http/, "ws")}call`);
  const seen = [];
  const waiting = new Set();
  let queue = Buffer.alloc(0);
  let sound = 0;
  let from = 0;
  socket.on("message", (data, binary) => {
    if (binary) {
      sound += data.length;
      return;
    }
    seen.push(JSON.parse(String(data)));
    for (const look of waiting) look();
  });
  // The next message that fits, after the last one asked for.
  const until = (what, fits, seconds = 40) =>
    new Promise((resolve, reject) => {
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
  await new Promise((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  const instructions = "You are on a voice call. Answer in short spoken sentences.";
  socket.send(JSON.stringify({ t: "start", brain, model, instructions }));
  await until("ready", (m) => m.t === "ready", 120);
  const feed = setInterval(() => {
    const piece = Buffer.alloc(PIECE);
    queue.copy(piece, 0, 0, PIECE);
    queue = queue.subarray(PIECE);
    socket.send(piece);
  }, 100);
  return {
    seen,
    until,
    packet: (stage, seconds) =>
      until(stage, (m) => m.t === "packet" && m.stage === stage && !m.live, seconds),
    say: (name) => {
      queue = Buffer.concat([queue, soundOf(name)]);
    },
    tap: (i) => socket.send(JSON.stringify({ t: "go", i })),
    pause: (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000)),
    seconds: () => sound / 48000,
    hangUp: () => {
      clearInterval(feed);
      socket.close();
    },
  };
}

const CALLS = {
  async echo({ url }) {
    const call = await dial(url, "echo");
    call.say("question");
    assert.match((await call.packet("words")).text, /cat/i);
    assert.match((await call.packet("reply")).text, /^I heard: .*cat/i);
    await call.packet("played");
    assert.ok(call.seen.find((m) => m.t === "total").ms > 0);
    assert.ok(call.seconds() > 1);
    await call.until("load", (m) => m.t === "loads");
    call.say("repeat");
    assert.equal((await call.packet("command")).title, "Command: repeat last");
    assert.equal((await call.packet("played")).title, "Played from memory");
    await call.pause(5);
    call.say("timing");
    assert.equal((await call.packet("command")).title, "Command: how fast was that");
    await call.packet("played");
    await call.pause(6);
    call.say("end");
    await call.until("end", (m) => m.t === "ended");
    call.hangUp();
  },
  async parts({ url }) {
    const call = await dial(url, "claude", "haiku");
    const at = (i) => (m) => m.t === "parts" && m.at === i;
    call.say("long");
    await call.packet("reply", 60);
    const { parts } = call.seen.findLast((m) => m.t === "parts");
    assert.ok(parts.length > 1);
    assert.ok(!parts.join().includes("%#"));
    await call.pause(8);
    call.say("next");
    await call.until("part 2", at(1));
    await call.packet("played");
    await call.pause(10);
    call.say("previous");
    await call.until("part 1", at(0));
    assert.equal((await call.packet("played")).title, "Played from memory");
    call.tap(1);
    await call.until("part 2", at(1));
    call.hangUp();
  },
  async strict({ url }) {
    const call = await dial(url, "strict");
    call.say("question");
    await call.packet("missed");
    await call.until("tone", (m) => m.t === "tone");
    assert.ok(!call.seen.some((m) => m.t === "sent"));
    assert.equal(call.seconds(), 0);
    call.say("claude");
    await call.until("Claude", (m) => m.t === "brain" && m.brain === "claude");
    await call.packet("played");
    await call.pause(4);
    call.say("strict");
    await call.until("Deterministic", (m) => m.t === "brain" && m.brain === "strict");
    call.hangUp();
  },
  async notes({ url, notes }) {
    const read = () =>
      readFileSync(notes, "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l));
    const call = await dial(url, "strict");
    call.say("suggestion");
    await call.packet("words");
    call.say("more");
    assert.equal((await call.packet("noted")).title, "Saved: suggestion");
    const saved = read().at(-1);
    assert.equal(saved.type, "suggestion");
    assert.match(saved.text, /buttons.*text/i);
    await call.packet("played");
    await call.pause(4);
    call.say("scratch");
    await call.packet("command");
    await call.until("change", (m) => m.t === "noted");
    assert.equal(read().at(-1).of, saved.id);
    const listed = await (await fetch(`${url}notes.json`)).json();
    assert.equal(listed.notes.at(-1).status, "taken back");
    call.hangUp();
  },
  async tiny({ url }) {
    const call = await dial(url, "tiny");
    call.say("question");
    const reply = await call.packet("reply", 60);
    assert.ok(reply.text);
    assert.ok(!reply.text.includes("%#"));
    await call.packet("played");
    call.hangUp();
  },
};

await makeAudio();
const server = await startServer();
let failed = 0;
for (const name of process.argv[2] ? process.argv.slice(2) : Object.keys(CALLS)) {
  try {
    await CALLS[name](server);
    console.log(`ok      ${name}`);
  } catch (error) {
    failed++;
    console.log(`failed  ${name}: ${error.message}`);
  }
}
server.stop();
process.exit(failed ? 1 : 0);
