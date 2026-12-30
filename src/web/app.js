// The page on your device: the microphone and speaker, the call to the server, and the Voice and Brain tabs.
import { clearFlow, loadNow, loads, packet, parts, state, total } from "./flow.js";
import { callStarted, filesTab, turnLost } from "./files.js";

const $ = (id) => document.getElementById(id);
let brains = {}; // each brain and its models, as the server lists them
const VOICES = {
  M1: "Man 1",
  M2: "Man 2",
  M3: "Man 3",
  M4: "Man 4",
  M5: "Man 5",
  F1: "Woman 1",
  F2: "Woman 2",
  F3: "Woman 3",
  F4: "Woman 4",
  F5: "Woman 5",
};
const WHERE = {
  claude: "Claude, by way of Claude Code on the server.",
  local: "A local model on the server.",
  tiny: "A tiny model. Quick, but often wrong.",
  strict: "Nobody. The page matches your words against its list of commands.",
  echo: "Nobody. It repeats you.",
};

function pickBrain() {
  const brain = $("brain").value,
    models = brains[brain]?.models ?? [];
  $("model").replaceChildren(...models.map((m) => new Option(m, m)));
  $("model").closest("label").hidden = !models.length;
  $("where").textContent = WHERE[brain];
}
$("brain").onchange = pickBrain;
pickBrain();
fetch("/brains.json")
  .then((r) => r.json())
  .then((list) => {
    brains = list;
    pickBrain();
  });
for (const [id, start] of [
  ["voice-talk", "F1"],
  ["voice-rule", "M1"],
]) {
  $(id).replaceChildren(...Object.entries(VOICES).map(([v, name]) => new Option(name, v)));
  let kept;
  try {
    kept = localStorage.getItem(id);
  } catch {
    /* private window */
  }
  $(id).value = VOICES[kept] ? kept : start;
  $(id).onchange = () => {
    try {
      localStorage.setItem(id, $(id).value);
    } catch {
      /* private window */
    }
  };
}

// "I didn't get that": two short falling notes, over whatever is playing.
function tone() {
  if (!audio) return;
  for (const [i, pitch] of [392, 262].entries()) {
    const at = audio.currentTime + 0.02 + i * 0.14,
      note = audio.createOscillator(),
      loud = audio.createGain();
    note.type = "triangle";
    note.frequency.value = pitch;
    loud.gain.setValueAtTime(0, at);
    loud.gain.linearRampToValueAtTime(0.25, at + 0.015);
    loud.gain.linearRampToValueAtTime(0, at + 0.13);
    note.connect(loud).connect(audio.destination);
    note.start(at);
    note.stop(at + 0.14);
  }
}

const el = (tag, text, className) =>
  Object.assign(document.createElement(tag), {
    textContent: text ?? "",
    className: className ?? "",
  });
const light = (id, on) => $(`p-${id}`).classList.toggle("on", on);
const status = (text) => {
  $("status").textContent = text;
};

let socket,
  audio,
  stream,
  nextTime = 0,
  playing = new Set(),
  turns = new Map(),
  heardLine,
  live = false,
  empty = true,
  thinking = false;

function add(node) {
  if (empty) {
    $("log").replaceChildren();
    empty = false;
  }
  $("log").prepend(node);
  return node;
}

function turn(n) {
  if (turns.has(n)) return turns.get(n);
  const box = add(el("div", "", "box"));
  box.append(el("b", `Turn ${n}`));
  const t = {
    box,
    heard: el("p"),
    sent: el("details"),
    reply: el("p"),
    said: el("p", "", "small"),
    time: el("p", "", "small"),
  };
  box.append(t.heard, t.sent, t.reply, t.said, t.time);
  turns.set(n, t);
  return t;
}

function play(data) {
  const samples = new Int16Array(data);
  const buffer = audio.createBuffer(1, samples.length, 24000);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) channel[i] = samples[i] / 32768;
  const source = audio.createBufferSource();
  source.buffer = buffer;
  source.connect(audio.destination);
  nextTime = Math.max(audio.currentTime + 0.05, nextTime);
  source.start(nextTime);
  nextTime += buffer.duration;
  playing.add(source);
  light("tts", true);
  light("spk", true);
  source.onended = () => {
    playing.delete(source);
    if (!playing.size) {
      light("tts", false);
      light("spk", false);
    }
  };
}

function hush() {
  for (const source of playing) source.stop();
  playing.clear();
  nextTime = 0;
  light("tts", false);
  light("spk", false);
}

// The brain side: one box per turn, each step in the order it happened.
const minds = new Map();
function mind(m) {
  if (!minds.has(m.n)) {
    if (!minds.size) $("mind").replaceChildren();
    const box = el("div", "", "box");
    box.append(el("b", m.n ? `Turn ${m.n}` : "Before you speak"));
    $("mind").prepend(box);
    minds.set(m.n, { box, from: m.at });
  }
  const { box, from } = minds.get(m.n);
  const step = el("div", "", "step");
  step.append(el("span", `${((m.at - from) / 1000).toFixed(1)} s `, "small"), el("span", m.title));
  if (m.text) step.append(el("p", m.text, "words"));
  if (m.raw) {
    const more = el("details");
    more.append(el("summary", "Exactly as sent or received"), el("pre", m.raw));
    step.append(more);
  }
  box.append(step);
}
function tab(name) {
  document.body.dataset.tab = name;
  for (const b of document.querySelectorAll(".tabs button"))
    b.setAttribute("aria-pressed", b.dataset.tab === name);
  filesTab(name === "files");
}
for (const b of document.querySelectorAll(".tabs button")) b.onclick = () => tab(b.dataset.tab);
tab("flow");

const flow = { packet, parts, state, total, loads, load: loadNow };
let awake; // keeps the phone's screen on during a call
const stayAwake = async () => {
  try {
    awake = await navigator.wakeLock?.request("screen");
  } catch {
    /* not allowed now */
  }
};
document.addEventListener("visibilitychange", () => {
  if (live && document.visibilityState === "visible") {
    void stayAwake();
    void audio?.resume();
  }
});
fetch("/commands.json")
  .then((r) => r.json())
  .then((list) =>
    $("commands").replaceChildren(
      ...list.flatMap((c) => [el("dt", c.say.map((s) => `“${s}”`).join(", ")), el("dd", c.does)]),
    ),
  );

// Notes you left by voice, newest first.
async function showNotes() {
  const { kinds, notes } = await (await fetch("/notes.json")).json();
  $("note-kinds").replaceChildren(
    ...kinds.flatMap((k) => [
      el(
        "dt",
        k.say
          .slice(0, 4)
          .map((s) => `“${s}…”`)
          .join(", "),
      ),
      el("dd", k.does),
    ]),
  );
  $("notes").replaceChildren(
    ...(notes.length
      ? notes.toReversed().map((n) => {
          const box = el("details", "", "box");
          box.append(
            el(
              "summary",
              `${n.type}: ${n.text}${n.status === "taken back" ? " (taken back)" : ""}`,
            ),
            el("pre", JSON.stringify(n, null, 2)),
          );
          return box;
        })
      : [el("p", "None yet.", "small")]),
  );
}
void showNotes();

function receive(m) {
  if (m.t === "noted") void showNotes();
  flow[m.t]?.(m);
  if (m.t === "packet" && m.stage === "failed") turnLost();
  if (m.t === "brain") {
    $("brain").value = m.brain;
    pickBrain();
    if (m.model) $("model").value = m.model;
  }
  if (m.t === "tone") {
    tone();
    add(el("p", "No command matched, so nothing was done.", "dropped"));
  }
  if (m.t === "mind") mind(m);
  if (m.t === "ready") {
    live = true;
    status("Listening. Talk now.");
    void stayAwake();
    $("go").disabled = false;
  }
  if (m.t === "heard") {
    heardLine = m.text;
    light("stt", true);
    setTimeout(() => light("stt", false), 600);
    if (thinking) add(el("p", `Heard while the last reply was still coming: “${m.text}”`, "small"));
  }
  if (m.t === "sent") {
    const t = turn(m.n);
    t.heard.append(el("b", "You: "), m.latest);
    const held = m.keepsChat ? "Already in its chat, not sent again" : "Sent again";
    const exact = [
      `Sent now:\n${m.latest}`,
      `${held}. Instructions:\n${m.instructions}`,
      m.earlier.length
        ? `${held}. Earlier in this call:\n${m.earlier.map((e) => `${e.role}: ${e.content}`).join("\n")}`
        : `Earlier turns in this call: ${m.earlierTurns}`,
    ];
    t.sent.append(
      el("summary", `Sent to ${m.to}. Tap to see what was sent.`),
      el("pre", exact.join("\n\n")),
    );
    t.reply.append(el("b", "Came back: "), (t.text = el("span")));
    light("brain", true);
    thinking = true;
  }
  if (m.t === "delta") turn(m.n).text.textContent += m.piece;
  if (m.t === "reply") {
    const t = turn(m.n);
    light("brain", false);
    thinking = false;
    if (m.error) {
      t.reply.append(el("span", ` Failed: ${m.error}`, "error"));
      return;
    }
    t.text.textContent = m.reply;
    if (m.newer) t.said.textContent = "Not spoken: you had said something newer.";
    t.time.textContent = `Reply started after ${((m.first ?? m.whole) / 1000).toFixed(1)} s, finished after ${(m.whole / 1000).toFixed(1)} s.`;
    t.latestTurn = true;
    current = t;
  }
  if (m.t === "said") {
    const line = current?.said ?? add(el("p", "", "small"));
    line.textContent += line.textContent ? ` ${m.text}` : `Read aloud: ${m.text}`;
  }
  if (m.t === "sound")
    turn(m.n).time.textContent += ` First sound ${(m.ms / 1000).toFixed(1)} s after that.`;
  if (m.t === "cut") {
    hush();
    add(el("p", "You talked over it, so the voice stopped.", "small"));
  }
  if (m.t === "note") {
    if (!live) status(m.text);
    add(el("p", m.text, m.kind));
  }
  if (m.t === "ended") stop();
}
let current;

async function start() {
  $("go").disabled = true;
  minds.clear();
  clearFlow();
  void callStarted();
  $("mind").replaceChildren(el("p", "Starting…", "small"));
  status("Asking for the microphone…");
  try {
    if (!navigator.mediaDevices)
      throw new Error("this browser gives no microphone to this address");
    if (navigator.audioSession) navigator.audioSession.type = "play-and-record"; // iPhone: hear and speak at once
    audio = new AudioContext();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
    await audio.audioWorklet.addModule("/mic.js");
    await audio.resume();
    const node = new AudioWorkletNode(audio, "mic");
    const silent = audio.createGain();
    silent.gain.value = 0;
    audio.createMediaStreamSource(stream).connect(node).connect(silent).connect(audio.destination);
    socket = new WebSocket(
      `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/call`,
    );
    socket.binaryType = "arraybuffer";
    socket.onopen = () =>
      socket.send(
        JSON.stringify({
          t: "start",
          brain: $("brain").value,
          model: $("model").value,
          voices: { talk: $("voice-talk").value, rule: $("voice-rule").value },
          instructions: $("instructions").value,
        }),
      );
    socket.onmessage = (event) =>
      typeof event.data === "string" ? receive(JSON.parse(event.data)) : play(event.data);
    socket.onclose = () => stop();
    node.port.onmessage = (event) => {
      const samples = new Int16Array(event.data);
      let sum = 0;
      for (const s of samples) sum += (s / 32768) ** 2;
      const level = Math.sqrt(sum / samples.length);
      $("level").value = level;
      light("mic", level > 0.02);
      if (live && socket.readyState === 1) socket.send(event.data);
    };
    $("go").textContent = "Stop call";
    $("go").disabled = false;
  } catch (error) {
    stop();
    status(`Could not start: ${error.message}`);
  }
}

function stop() {
  if (!audio) {
    $("go").disabled = false;
    return;
  }
  hush();
  stream?.getTracks().forEach((track) => track.stop());
  audio.close();
  const old = socket;
  audio = stream = socket = undefined;
  live = false;
  current = undefined;
  thinking = false;
  turns = new Map();
  if (old) {
    old.onclose = null;
    old.close();
  }
  for (const id of ["mic", "stt", "brain", "tts", "spk"]) light(id, false);
  $("level").value = 0;
  void awake?.release();
  awake = undefined;
  $("go").textContent = "Start call";
  $("go").disabled = false;
  status("Not in a call.");
}

document.addEventListener("go-part", (e) => {
  if (live && socket?.readyState === 1) socket.send(JSON.stringify({ t: "go", i: e.detail }));
});
$("go").onclick = () => (audio ? stop() : void start());
