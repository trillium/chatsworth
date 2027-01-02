// The page on your device: the microphone and speaker, the call to the server, and the Voice and Brain tabs.
import type {
  Answerer,
  BrainId,
  Brains,
  Command,
  NoteList,
  Picks,
  Show,
  ToPage,
  ToServer,
} from "../../contract/messages.ts";
import { PARTIALS, TONES, toneFor } from "../../contract/tones.ts";
import {
  connectWords,
  listensForSounds,
  showClicks,
  showNoise,
  showWords,
  words,
  wordsBox,
} from "./clicks.ts";
import { $, el } from "./dom.ts";
import { signal, signalOf } from "./effects.ts";
import { callStarted, filesTab, turnLost } from "./files.ts";
import {
  clearFlow,
  type KeptRow,
  keptFlow,
  loadNow,
  loads,
  packet,
  parts,
  restoreFlow,
  state,
  total,
} from "./flow.ts";
import { icon } from "./icons.ts";
import { address, joinCalls } from "./joined.ts";
import { forgetAll, keepView, recall, remember } from "./keep.ts";
import { clearMap, mapHears, mapListens, mapPlays, mapRests, mapSees } from "./map.ts";
import { showMisses } from "./misses.ts";
import { sharedPicks } from "./picks.ts";
import { connectSamples, samplesOver, samplesReady, showSamples, showSampling } from "./samples.ts";
import { clearSounds } from "./sounds.ts";

type Line = {
  box: HTMLElement;
  heard: HTMLElement;
  sent: HTMLElement;
  reply: HTMLElement;
  text: HTMLElement;
  said: HTMLElement;
  time: HTMLElement;
};

const go = $<HTMLButtonElement>("go");
const joined = joinCalls({
  busy: () => Boolean(audio),
  join() {
    remember("chat"); // what this page shows from here on is that call
    remember("in-call");
    clearTalk();
    showWords("");
    clearSounds();
    $("log").replaceChildren();
    go.textContent = "End call";
    status("Joining a call that another app holds…");
  },
  leave() {
    settle();
    input("listen").disabled = false;
    showPicks();
    wordsBox(live, byClick());
  },
  receive: (m) => receive(m),
  level: (level) => micLevel(level),
});
const picks = sharedPicks(showPicks);
const input = (id: string) => $<HTMLSelectElement | HTMLTextAreaElement>(id);
let live = false; // in a call
let clicking = false; // and by clicks
let chat = ""; // the name of the chat in this call
let carrying = false; // it began before this page was last opened
let brains: Partial<Brains> = {}; // each brain and its models, as the server lists them
const VOICES: Record<string, string> = {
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
const WHERE: Record<string, string> = {
  claude: "Claude, by way of Claude Code on the server.",
  base: "A local model that files what you say. Another model takes over when it can't: Claude while hosted models are on, and the strongest local one while they are off.",
  local: "A local model on the server.",
  tiny: "A tiny model. Quick, but often wrong.",
  mate: "Your first mate, in a call that an app holds. This page's own calls ask Claude while hosted models are on, and a local model while they are off.",
  strict: "Nobody. The page matches your words against its list of commands.",
  echo: "Nobody. It repeats you.",
};

function pickBrain() {
  const brain = input("brain").value;
  const models = brains[brain as BrainId]?.models ?? [];
  $("model").replaceChildren(...models.map((m) => new Option(m, m)));
  const label = $("model").closest("label");
  if (label) label.hidden = !models.length;
  const picked = picks.now()?.models[brain as BrainId];
  if (picked && models.includes(picked)) input("model").value = picked;
  $("where").textContent = WHERE[brain];
}

// The switch: Commands answers only what is on the list, and the other side is the brain you last used.
let other = "claude";
const hostedOff = () => picks.now()?.hosted === false;
/** The side that the switch goes back to: Claude is not one while hosted models are off. */
const backTo = () => (other === "claude" && hostedOff() ? "local" : other);
let chosen = "claude"; // what the list held when a pick was last accepted
function showSwitch() {
  const brain = input("brain").value;
  if (brain !== "strict") other = brain;
  const name = $("brain").querySelector(`[value=${backTo()}]`)?.textContent;
  $("to-brain").textContent = name ?? other;
  $("to-strict").setAttribute("aria-pressed", String(brain === "strict"));
  $("to-brain").setAttribute("aria-pressed", String(brain !== "strict"));
}
/** Who answers a call that picked nothing, or Claude: Claude only while hosted models are on. */
const shownBrain = (now: Picks) =>
  (now.brain ?? "claude") === "claude" && !now.hosted ? "local" : (now.brain ?? "claude");
function pickedBrain() {
  // Asking for Claude while hosted models are off changes nothing, on the page or on the server.
  if (input("brain").value === "claude" && hostedOff()) {
    input("brain").value = chosen;
    $("hosted-refused").hidden = false;
    pickBrain();
    return showSwitch();
  }
  chosen = input("brain").value;
  $("hosted-refused").hidden = true;
  pickBrain();
  picks.pick({ brain: input("brain").value as Answerer });
  if (joined.on()) return answerWith();
  showSwitch();
}
const flip = (on: boolean) => {
  if (live) return tell({ t: "strict", on, brain: backTo() });
  input("brain").value = on ? "strict" : backTo();
  pickedBrain();
};
$("to-strict").onclick = () => flip(true);
$("to-brain").onclick = () => flip(false);
// In a call that an app holds, a pick counts at once.
const answerWith = () =>
  tell({ t: "use", brain: input("brain").value, model: input("model").value });
$("model").onchange = () => {
  picks.pick({ models: { [input("brain").value]: input("model").value } });
  if (joined.on()) answerWith();
};
$("brain").onchange = pickedBrain;
pickBrain();
showSwitch();
const listed = fetch("/brains.json")
  .then((r) => r.json())
  .then((list) => {
    brains = list;
    pickBrain();
  });
const voiceList = () => Object.entries(VOICES).map(([v, name]) => new Option(name, v));
for (const id of ["voice-talk", "voice-rule"]) $(id).replaceChildren(...voiceList());
input("voice-rule").value = "M1";
const pickVoices = () =>
  picks.pick({ voices: { talk: input("voice-talk").value, rule: input("voice-rule").value } });
$("voice-talk").onchange = pickVoices;
$("voice-rule").onchange = pickVoices;
$("hosted").onchange = () => picks.pick({ hosted: input("hosted").value === "on" });
$("listen").onchange = () => picks.pick({ listen: input("listen").value as Picks["listen"] });
$("boost").onchange = () => picks.pick({ boost: Number(input("boost").value) });
$("instructions").onchange = () => picks.pick({ instructions: input("instructions").value });

/** What the server keeps, on the page. In a call, the top of the page shows what that call has instead. */
function showPicks() {
  const now = picks.now();
  if (!now) return;
  if (!audio && !joined.on()) {
    input("brain").value = shownBrain(now);
    chosen = input("brain").value;
    pickBrain();
    showSwitch();
    input("listen").value = now.listen;
    wordsBox(live, byClick());
  }
  input("hosted").value = now.hosted ? "on" : "off";
  if (now.hosted) $("hosted-refused").hidden = true;
  $("hosted-note").hidden = !now.hosted;
  showSwitch();
  input("boost").value = String(now.boost);
  input("voice-talk").value = now.voices.talk;
  input("voice-rule").value = now.voices.rule;
  const box = input("instructions");
  if (document.activeElement !== box) box.value = now.instructions;
}

// Short notes, over whatever is playing.
const queued = new Set<OscillatorNode>(); // a tone that waits for the voice, and is dropped with it
function tone(kind?: string) {
  const known = toneFor(kind);
  if (!audio || !known) return;
  const from = known === "more" ? Math.max(audio.currentTime, nextTime) : audio.currentTime;
  for (const [i, pitch] of TONES[known].entries()) {
    const at = from + 0.02 + i * 0.14;
    const note = audio.createOscillator();
    const loud = audio.createGain();
    const none = [0, ...PARTIALS.map(() => 0)];
    note.setPeriodicWave(audio.createPeriodicWave(none, [0, ...PARTIALS]));
    note.frequency.value = pitch;
    loud.gain.setValueAtTime(0, at);
    loud.gain.linearRampToValueAtTime(0.25, at + 0.015);
    loud.gain.linearRampToValueAtTime(0, at + 0.13);
    note.connect(loud).connect(audio.destination);
    note.start(at);
    note.stop(at + 0.14);
    if (known !== "more") continue;
    queued.add(note);
    note.onended = () => queued.delete(note);
  }
}

const light = (id: string, on: boolean) => $(`p-${id}`).classList.toggle("on", on);
const status = (text: string) => {
  $("status").textContent = text;
};

let socket: WebSocket | undefined;
let audio: AudioContext | undefined;
let letGo: (() => void) | undefined; // of the lock that says this tab is in a call
let stream: MediaStream | undefined;
let nextTime = 0;
const playing = new Set<AudioBufferSourceNode>();
let turns = new Map<number, Line>();
let current: Line | undefined; // the turn being read out
let empty = true;
let thinking = false;

function add(node: HTMLElement) {
  if (empty) {
    $("log").replaceChildren();
    empty = false;
  }
  $("log").prepend(node);
  return node;
}

function turn(n: number) {
  const known = turns.get(n);
  if (known) return known;
  const box = add(el("div", "", "box"));
  box.append(el("b", `Turn ${n}`));
  const t: Line = {
    box,
    heard: el("p"),
    sent: el("details"),
    reply: el("p"),
    text: el("span"),
    said: el("p", "", "small"),
    time: el("p", "", "small"),
  };
  box.append(t.heard, t.sent, t.reply, t.said, t.time);
  turns.set(n, t);
  return t;
}

function play(data: ArrayBuffer) {
  if (!audio) return;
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
  mapPlays(true);
  source.onended = () => {
    playing.delete(source);
    if (!playing.size) {
      light("tts", false);
      light("spk", false);
      mapPlays(false);
    }
  };
}

function hush() {
  for (const note of queued) note.stop();
  queued.clear();
  for (const source of playing) source.stop();
  playing.clear();
  nextTime = 0;
  light("tts", false);
  light("spk", false);
  mapPlays(false);
}

// The brain side: one box per turn, each step in the order it happened.
const minds = new Map<number, { box: HTMLElement; from: number }>();
function mind(m: Extract<ToPage, { t: "mind" }>) {
  let known = minds.get(m.n);
  if (!known) {
    if (!minds.size && !carrying) $("mind").replaceChildren();
    const box = el("div", "", "box");
    box.append(el("b", m.n ? `Turn ${m.n}` : "Before you speak"));
    $("mind").prepend(box);
    known = { box, from: m.at };
    minds.set(m.n, known);
  }
  const { box, from } = known;
  const step = el("div", "", "mt-2 border-t border-line pt-1.5");
  step.append(el("span", `${((m.at - from) / 1000).toFixed(1)} s `, "small"), el("span", m.title));
  if (m.text) step.append(el("p", m.text, "my-1 whitespace-pre-wrap wrap-anywhere"));
  if (m.raw) {
    const more = el("details");
    more.append(el("summary", "Exactly as sent or received"), el("pre", m.raw));
    step.append(more);
  }
  box.append(step);
}
const tabs = document.querySelectorAll<HTMLButtonElement>(".tabs button");
function tab(name = "flow") {
  document.body.dataset.tab = name;
  for (const b of tabs) b.setAttribute("aria-pressed", String(b.dataset.tab === name));
  filesTab(name === "files");
  if (name === "sounds") void Promise.all([showMisses(), showSamples()]);
  remember("tab", name);
}
const PICTURES: Record<string, string> = {
  flow: "flow",
  map: "map",
  sounds: "bird",
  voice: "sound",
  mind: "brain",
  files: "files",
  setup: "setup",
};
for (const b of tabs) {
  b.prepend(icon(PICTURES[b.dataset.tab ?? "flow"]));
  b.onclick = () => tab(b.dataset.tab);
}
tab(recall("tab", "flow"));

// A spoken "next slide" or "show sounds". A frontend that draws the page in its own way takes the event for itself.
function show(where: Show) {
  const how = { detail: where, cancelable: true };
  if (!document.dispatchEvent(new CustomEvent("show", how))) return;
  const seen = [...tabs].filter((b) => b.offsetParent);
  const by = { next: 1, previous: -1 }[where as string];
  const now = seen.findIndex((b) => b.dataset.tab === document.body.dataset.tab);
  if (by) return tab(seen[(now + by + seen.length) % seen.length]?.dataset.tab);
  const name = where === "steps" ? "flow" : where;
  if (seen.some((b) => b.dataset.tab === name)) tab(name);
}

let awake: WakeLockSentinel | undefined; // keeps the phone's screen on during a call
const stayAwake = async () => {
  try {
    awake = await navigator.wakeLock?.request("screen");
  } catch {
    /* not allowed now */
  }
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  joined.sit(); // a phone drops it while the page is away
  if (live) {
    void stayAwake();
    void audio?.resume();
  } else void comeBack();
});
fetch("/commands.json")
  .then((r) => r.json())
  .then((list: Command[]) =>
    $("commands").replaceChildren(
      ...list.flatMap((c) => [el("dt", c.say.map((s) => `“${s}”`).join(", ")), el("dd", c.does)]),
    ),
  );

// Notes you left by voice, newest first.
async function showNotes() {
  const { kinds, notes }: NoteList = await (await fetch("/notes.json")).json();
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

function receive(m: ToPage & { ago?: number }) {
  const what = signalOf(m);
  if (what && m.ago === undefined) signal(what);
  mapSees(m);
  if (m.t === "chat" && carrying && !m.kept) clearTalk(); // it had ended, so this one is new
  if (m.t === "noted") void showNotes();
  if (m.t === "miss") void showMisses();
  if (m.t === "sampled") void showSamples();
  if (m.t === "sampling") {
    showSampling(m);
    void listenRaw(m.on);
  }
  if (m.t === "show" && m.ago === undefined) show(m.where);
  if (m.t === "packet") {
    packet(m);
    if (m.stage === "failed") turnLost();
  }
  if (m.t === "parts") parts(m);
  if (m.t === "state") state(m);
  if (m.t === "total") total(m);
  if (m.t === "loads") loads(m);
  if (m.t === "load") loadNow(m);
  if (m.t === "brain") {
    input("brain").value = m.brain;
    chosen = m.brain; // a refused pick goes back to who is listening in this call
    if (m.other && joined.on()) other = m.other;
    pickBrain();
    showSwitch();
    if (m.model) input("model").value = m.model;
  }
  if (m.t === "clicks") showClicks(m);
  if (m.t === "noise") showNoise(m);
  if (m.t === "tone") {
    tone(m.kind);
    if (!m.kind) add(el("p", "No command matched, so nothing was done.", "text-sm"));
  }
  if (m.t === "mind") mind(m);
  if (m.t === "ready") {
    live = true;
    if (!joined.on()) {
      remember("chat", chat);
      remember("in-call", Date.now());
    }
    if (m.listen) {
      clicking = m.listen === "clicks";
      input("listen").value = m.listen;
      input("listen").disabled = true; // the app asked for it as the call began
    }
    wordsBox(live, clicking);
    if (joined.on()) status("In a call that another app holds. Its sound stays there.");
    else status(clicking ? "Ready. Start when you like." : "Listening. Talk now.");
    void stayAwake();
    if (!joined.on()) {
      void navigator.locks?.request(CALL, () => {
        return new Promise<void>((done) => {
          letGo = done;
        });
      });
      if (audio?.state !== "running") status("Tap anywhere to go on.");
    }
    go.disabled = false;
    samplesReady();
  }
  if (m.t === "heard") {
    if (!clicking) showWords(m.text);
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
    t.reply.append(el("b", "Came back: "), t.text);
    light("brain", true);
    thinking = true;
  }
  if (m.t === "delta") turn(m.n).text.textContent += m.piece;
  if (m.t === "reply") {
    const t = turn(m.n);
    light("brain", false);
    thinking = false;
    if (m.error) {
      t.reply.append(el("span", ` Failed: ${m.error}`, "text-sm text-warn"));
      return;
    }
    const whole = m.whole ?? 0;
    t.text.textContent = m.reply;
    if (m.newer) t.said.textContent = "Not spoken: you had said something newer.";
    t.time.textContent = `Reply started after ${((m.first ?? whole) / 1000).toFixed(1)} s, finished after ${(whole / 1000).toFixed(1)} s.`;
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
    add(el("p", m.text, NOTE[m.kind]));
  }
  if (m.t === "ended" && !joined.on()) stop(true);
}
const NOTE: Record<string, string> = { dropped: "text-sm", error: "text-sm text-warn" };
const byClick = () => input("listen").value === "clicks";
function tell(m: ToServer) {
  if (joined.on()) joined.send(m);
  else if (socket?.readyState === 1) socket.send(JSON.stringify(m));
}

connectWords(tell);
void listensForSounds.then(mapListens);
connectSamples({ live: () => live, begin: () => audio || void start(), tell });
wordsBox(live, byClick());
$("listen").addEventListener("change", () => {
  if (!live) wordsBox(live, byClick());
});

// A new chat, or one that has ended: what was shown makes room.
function clearTalk() {
  carrying = false;
  minds.clear();
  clearFlow();
  clearMap();
  void callStarted();
  $("mind").replaceChildren(el("p", "Starting…", "small"));
}
function micLevel(level: number) {
  $<HTMLMeterElement>("level").value = level;
  light("mic", level > 0.02);
  mapHears(level);
}

const openMic = (clean: boolean) =>
  navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: clean,
      noiseSuppression: clean,
      autoGainControl: clean,
      channelCount: 1,
    },
  });
let filters = false; // whether this call's microphone goes through the browser's filters for speech
let ears: AudioWorkletNode | undefined;
let source: MediaStreamAudioSourceNode | undefined;
let raw = false;
/** Samples need the microphone as it is. A browser may not change one that is open, so it is opened anew. */
async function listenRaw(on: boolean) {
  if (!filters || on === raw || !audio || !ears) return;
  raw = on;
  const sound = audio;
  const next = await openMic(!on).catch(() => undefined);
  if (!next) return add(el("p", "The microphone keeps its filters, which can wipe out a sound."));
  const old = audio === sound ? stream : next; // or the call has ended meanwhile
  for (const track of old?.getTracks() ?? []) track.stop();
  if (old === next) return;
  source?.disconnect();
  source = sound.createMediaStreamSource(next);
  source.connect(ears);
  stream = next;
}

async function start() {
  go.disabled = true;
  joined.stand();
  // Or a call could begin with the wrong picks, or with filters that wipe out your sounds.
  const [, , sounds] = await Promise.all([picks.known, listed.catch(() => {}), listensForSounds]);
  chat = recall("chat", "");
  carrying = chat !== "";
  if (!carrying) {
    chat = Array.from(crypto.getRandomValues(new Uint32Array(3)), (n) => n.toString(36)).join("");
    clearTalk();
  }
  status("Asking for the microphone…");
  try {
    if (!navigator.mediaDevices)
      throw new Error("this browser gives no microphone to this address");
    const { audioSession } = navigator as { audioSession?: { type: string } };
    if (audioSession) audioSession.type = "play-and-record"; // iPhone: hear and speak at once
    audio = new AudioContext();
    clicking = byClick();
    const clean = !clicking && !sounds; // filters made for speech can wipe a click out
    const draft = clicking && carrying ? words() : "";
    showWords(draft);
    wordsBox(live, clicking);
    filters = clean;
    raw = false;
    stream = await openMic(clean);
    await audio.audioWorklet.addModule("/mic.ts");
    await wake(audio);
    const node = new AudioWorkletNode(audio, "mic");
    const silent = audio.createGain();
    silent.gain.value = 0;
    source = audio.createMediaStreamSource(stream);
    source.connect(node).connect(silent).connect(audio.destination);
    ears = node;
    const ws = new WebSocket(address("call"));
    socket = ws;
    ws.binaryType = "arraybuffer";
    const shown = input("brain").value;
    const own = shown === "mate" ? "claude" : shown; // no first mate on a call of this page's own
    ws.onopen = () =>
      tell({
        t: "start",
        brain: own,
        listen: clicking ? "clicks" : "open",
        boost: Number(input("boost").value),
        model: own === shown ? input("model").value : picks.now()?.models.claude,
        voices: { talk: input("voice-talk").value, rule: input("voice-rule").value },
        instructions: input("instructions").value,
        chat,
        draft,
      });
    ws.onmessage = (event) =>
      typeof event.data === "string" ? receive(JSON.parse(event.data)) : play(event.data);
    ws.onclose = () => lost();
    node.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
      const samples = new Int16Array(event.data);
      let sum = 0;
      for (const s of samples) sum += (s / 32768) ** 2;
      micLevel(Math.sqrt(sum / samples.length));
      if (live && ws.readyState === 1) ws.send(event.data);
    };
    go.textContent = "Stop call";
    go.disabled = false;
  } catch (error) {
    stop(true);
    status(`Could not start: ${error instanceof Error ? error.message : error}`);
  }
}

/** `over` when the call has ended, and not only this page's part in it. */
function stop(over: boolean) {
  if (over) {
    remember("chat");
    remember("in-call");
  }
  letGo?.();
  letGo = undefined;
  if (!audio) {
    go.disabled = false;
    return joined.sit();
  }
  hush();
  if (live) tone("end");
  for (const track of stream?.getTracks() ?? []) track.stop();
  const speaker = audio;
  setTimeout(() => void speaker.close(), 700); // once the tone has been heard
  const old = socket;
  audio = stream = socket = undefined;
  if (old) {
    old.onclose = null;
    old.close();
  }
  settle();
  if (over) showPicks(); // a call that was only cut off keeps what it had, to be carried on
  joined.sit();
}
// What a call leaves behind on the page, its own or one that it joined.
function settle() {
  live = false;
  mapRests();
  samplesOver();
  wordsBox(live, byClick());
  current = undefined;
  thinking = false;
  turns = new Map();
  for (const id of ["mic", "stt", "brain", "tts", "spk"]) light(id, false);
  $<HTMLMeterElement>("level").value = 0;
  void awake?.release();
  awake = undefined;
  go.textContent = "Start call";
  go.disabled = false;
  status("Not in a call.");
}

document.addEventListener("go-part", (e) => {
  if (live) tell({ t: "go", i: (e as CustomEvent<number>).detail });
});
go.onclick = () => {
  if (joined.on()) tell({ t: "stop" });
  else if (audio) stop(true);
  else void start();
};

// ---- coming back: the page as you left it, and the call if you left one

const AN_HOUR = 60 * 60_000;
const CALL = "chatsworth-call"; // held by the one tab that is in a call
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Starts the sound. A browser may want a tap first, and then nothing is heard or sent until there is one. */
async function wake(sound: AudioContext) {
  await Promise.race([sound.resume(), pause(800)]);
  if (sound.state === "running") return;
  const again = () => void sound.resume();
  for (const tap of ["pointerdown", "keydown"]) addEventListener(tap, again, { once: true });
  sound.onstatechange = () => {
    if (sound.state === "running" && live) status("Listening. Talk now.");
  };
}

async function reachable() {
  try {
    return (await fetch("/clicks.json", { signal: AbortSignal.timeout(4000) })).ok;
  } catch {
    return false;
  }
}
const elsewhere = async () =>
  (await navigator.locks?.query())?.held?.some(({ name }) => name === CALL) ?? false;

let coming = false;
/** Carries on the call this browser was in, if it was cut off within the hour. */
async function comeBack() {
  const left = recall("in-call", 0);
  if (coming || audio || !left || document.hidden) return;
  await joined.known; // a call that another app holds comes first
  if (coming || audio || joined.on()) return;
  if (!carry.checked || Date.now() - left > AN_HOUR) return remember("in-call");
  coming = true;
  while (!document.hidden && !audio && !(await reachable())) {
    status("Server unreachable");
    await pause(3000);
  }
  if (!document.hidden && !audio && !joined.on() && !(await elsewhere())) await start();
  coming = false;
}
/** The line went dead, without either side ending the call. */
function lost() {
  stop(false);
  status("Server unreachable");
  setTimeout(comeBack, 1000);
}
setInterval(() => {
  if (live && !joined.on()) remember("in-call", Date.now());
}, 10_000);

const carry = $<HTMLInputElement>("carry");
carry.checked = recall("carry", true);
carry.onchange = () => remember("carry", carry.checked);

// Whether this browser will ask for the microphone again. Only the browser can decide that.
const MIC: Record<string, string> = {
  granted: "This browser remembers that this page may use the microphone.",
  prompt: "This browser will ask before it lets the page use the microphone.",
  denied: "This browser keeps the microphone from this page. You can change that in its settings.",
};
navigator.permissions
  ?.query({ name: "microphone" as PermissionName })
  .then((mic) => {
    const say = () => {
      $("mic-says").textContent = MIC[mic.state];
    };
    mic.onchange = say;
    say();
  })
  .catch(() => {}); // it doesn't say

$("forget-all").onclick = () => {
  stop(true);
  forgetAll();
  location.reload();
};

// What was shown, and where you were in it.
const MOST = 60; // boxes kept in each list
for (const id of ["log", "mind"]) {
  const shown = recall<string>(id, "");
  if (shown) $(id).innerHTML = shown; // this page's own, saved below
  if (shown && id === "log") empty = false;
  keepView(id, () => {
    while ($(id).children.length > MOST) $(id).lastChild?.remove();
    return $(id).innerHTML;
  });
}
restoreFlow(recall<KeptRow[]>("flow", []));
keepView("flow", keptFlow);
showWords(recall("words", ""));
keepView("words", words);
const at = recall("scroll", 0);
keepView("scroll", () => scrollY);
for (const ms of [0, 500]) setTimeout(() => at && scrollY < at && scrollTo(0, at), ms); // some of it loads later

void navigator.serviceWorker?.register("/sw.ts", { type: "module" }).catch(() => {});
joined.sit();
void comeBack();
