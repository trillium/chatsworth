// One call: browser mic -> speech server -> command or brain -> speech server -> browser speaker.
// Every hand-over is sent to the page as a "packet", which it draws as an icon.
import { randomUUID } from "node:crypto";
import WebSocket from "ws";
import type {
  BrainId,
  Command,
  Fact,
  FromApp,
  Load,
  Note,
  NoteKind,
  Packet,
  Phase,
  Program,
  Speaker,
  Stage,
  Tokens,
  ToPage,
  ToServer,
  Voices,
} from "../../contract/messages.ts";
import type { Tone } from "../../contract/tones.ts";
import { type AgentCommand, agentFor } from "./agent.ts";
import { BASE_INSTRUCTIONS } from "./base.ts";
import { BRAINS, type Brain, BusyError, makeBrain, type State, type Watch } from "./brain.ts";
import { makeClicks } from "./clicks.ts";
import { almostCommand, closest } from "./closest.ts";
import { COMMANDS, commandFor, showFor } from "./commands.ts";
import { config } from "./config.ts";
import { callFn, PLANNER } from "./functions.ts";
import { HOSTED_OFF, hostedEpoch, hostedOn, strongestLocal } from "./hosted.ts";
import { loadBetween, watchLoad } from "./load.ts";
import { type Called, type LogLine, logLine } from "./log.ts";
import { watchMisses } from "./misses.ts";
import { type NoteStart, noteFor, saveNote, takeBack } from "./notes.ts";
import { makeParking } from "./parking.ts";
import { BREAK, inParts } from "./parts.ts";
import { onPicks, picks, update } from "./picks.ts";
import { plannerStart } from "./planner.ts";
import { INBOX } from "./records.ts";
import { isSample, makeSampling, samplesFor } from "./samples/in-call.ts";
import type { LocalSpeechServer } from "./speech/server.ts";
import type { OpenSocket, VoiceEvents, VoiceSession } from "./speech/session.ts";
import { openLocalVoice } from "./speech/voice.ts";
import { isEcho, meaningful, spokenSentences } from "./speech/words.ts";
import { type TalonCommand, TalonError, talon } from "./talon.ts";
import { details, type Found, type Item, use } from "./tools.ts";

const FORMAT = `Split your reply into short parts with ${BREAK} between them, like this: first part ${BREAK} second part ${BREAK} third part. Each part is one or two spoken sentences that make sense alone, so never break in the middle of a sentence. The person hears the first part, then asks for each next one, so put the answer first and what matters less later. Use one part when that is enough, and never more than six. Never mention the parts or the marks.`;
const ECHO_MS = 1500;
const isCommand = (text: string) =>
  Boolean(commandFor(text) ?? samplesFor(text) ?? talon.match(text));
const NOTE_MS = 2500; // a pause this long ends a spoken note
const s1 = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const spokenSeconds = (ms: number) => `${(ms / 1000).toFixed(1)} seconds`;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const yours = config.tools.length
  ? ` Of your own, there is ${config.tools.map((tool) => tool.say[0]).join(", ")}.`
  : "";
const UNDONE = {
  answered: undefined,
  failed: "That did not finish. Something went wrong on my side.",
  slow: "I'm still working on it, and will put the answer in our conversation.",
};
const isBrain = (name: string): name is BrainId => Object.hasOwn(BRAINS, name);
/** The model to use when a brain is switched to by name. */
const modelOf = (brain: BrainId) => picks().models[brain] ?? BRAINS[brain].models[0];

type Choice = { brain: BrainId; model?: string };

/** One thing you said, from its first sound to the answer. A tap on the page has `u` 0. */
type Turn = {
  u: number;
  start: number;
  /** When you stopped talking, and when that was sure. */
  stopped?: number;
  end?: number;
  /** When each stage ran, to look up how busy the server was. */
  ran: Partial<Record<Stage, [from: number, to: number]>>;
  firstMs?: number;
  readyMs?: number;
  brainMs?: number;
  total?: number;
  tokens?: Tokens;
  /** The functions the brain called on the way to its answer. */
  calls?: Called[];
  /** You said "stop" before its answer came. */
  dropped?: boolean;
};

type Doing = { at: number; words: number; phase?: Phase; detail?: string };
/** Who hears what a brain does: the call it is in now. */
type Ears = { watch: Watch; state: State };
type Thinker = Brain & { turn?: Turn; doing?: Doing; ears: Ears };

/** A list from one of your programs, and which item's text is being read, if one is. */
type List = { items: Item[]; parts: string[]; inside?: number };

/** One part of a reply, with its sound once that was made. */
type Part = { text: string; chunks: Buffer[]; said: string[]; whole?: boolean };
type Reply = {
  turn: Turn;
  parts: Part[];
  at: number;
  /** Which part plays from when. */
  order: { i: number; from: number }[];
  until: number;
  /** Whether more parts are still being written. */
  coming: boolean;
  brainMs: number;
  total?: number;
  /** After "play all", each part starts the next. */
  all?: boolean;
  /** Not a brain's words: what one of your programs gave. */
  own?: boolean;
  list?: List;
  /** A part asked for before it was written. */
  wanted?: { i: number; turn: Turn };
};

type Mouth = {
  turn: Turn;
  at: number;
  made: number;
  audio: number;
  sentences: number;
  begun: number;
  first?: number;
  /** What the page itself said, when it said it: a command's answer. */
  said?: string;
  part?: Part;
  /** What to do once this part's sound is whole; until then it stays quiet. */
  after?: () => void;
};

/** What a call leaves behind when its page goes away, to carry on from. */
type Left = {
  brain: Thinker;
  choice: Choice;
  asked: string;
  /** `hostedEpoch()` when it was parked: a Claude chat from before the switch went off is dead. */
  epoch: number;
  instructions: string;
  turns: number;
  utterances: number;
  last?: Reply;
  close: () => void;
};
export const parking = makeParking<Left>();

type OpenNote = {
  turn: Turn;
  type: NoteKind;
  word: string;
  text: string[];
  said: string[];
  context: unknown;
  timer?: NodeJS.Timeout;
};

/** The parts read here of what the speech server says. */
type SpeechReport = {
  type?: string;
  text?: string;
  silence?: number;
  ms?: number;
  audioMs?: number;
};

/** Another app that holds the call (outside.ts). */
type App = {
  /** Asks its first mate. */
  ask(request: string): Promise<Omit<Extract<FromApp, { type: "result" }>, "type" | "id">>;
  /** Tells it what is being read out. */
  said(text: string): void;
};

export function call(browser: WebSocket, speech: LocalSpeechServer, app?: App) {
  let session: VoiceSession | undefined;
  let brain: Thinker | undefined;
  let choice: Choice = { brain: "echo" };
  let instructions = "";
  let turns = 0;
  let running = false;
  let handled = false;
  let speaking: { n: number; at: number } | undefined;
  let unwatch: (() => void) | undefined;
  let utterances = 0;
  /** What is being said now. */
  let utter: Turn | undefined;
  let silence = 800;
  /** What is being read out. */
  let mouth: Mouth | undefined;
  /** The last reply, in parts, with their sound. */
  let last: Reply | undefined;
  let replayUntil = 0;
  /** A turn whose reply is no longer wanted. */
  let dropping: Turn | undefined;
  /** Only listed commands act. */
  let strict = false;
  /** Words came while the voice was talking. */
  let held = false;
  let soundUntil = 0;
  const voices: Voices = { talk: "F1", rule: "M1" };
  /** A note still being said. */
  let noting: OpenNote | undefined;
  /** The last note saved in this call. */
  let saved: Note | undefined;
  /** What was just said, and what came of it. */
  let recent: { said: string; became: string }[] = [];
  /** The turn that waits for one of your programs. */
  let looking: Turn | undefined;
  /** Set when what is not understood is kept. */
  let misses: ReturnType<typeof watchMisses>;
  /** Set when you talk with clicks. */
  let clicks: ReturnType<typeof makeClicks> | undefined;
  let asked = "";
  /** The page's name for this chat. */
  let chat = "";
  /** Whether this brain puts the marks between parts; otherwise each sentence is one. */
  let marks = true;
  /** What the voice said lately, to know its echo. */
  const lately: string[] = [];
  const queue: { request: string; turn: Turn }[] = [];
  /** What the first mate still has, and its answers that were not read out yet. */
  const asks = new Set<Turn>();
  let answers: { turn: Turn; parts: string[] }[] = [];
  let answerTimer: NodeJS.Timeout | undefined;
  /** This call's name in the running log. */
  const callId = randomUUID().slice(0, 8);
  /** The first mate is there only on a call that its app holds. */
  const canUse = (name: string): name is BrainId => isBrain(name) && (name !== "mate" || !!app);
  const send = (m: ToPage) => browser.readyState === 1 && browser.send(JSON.stringify(m));
  const note = (text: string, kind = "note") => send({ t: "note", kind, text });

  /** The brain's words are in one voice, and everything else in the other. */
  const inTalk = () => Boolean(mouth?.part && !last?.own);
  const speaker = (): Speaker => (inTalk() ? "brain" : "page");

  function packet(turn: Turn, stage: Stage, p: Omit<Packet, "t" | "u" | "stage">) {
    if (!turn.u) return; // a tap, not something said
    if (p.from && p.to) turn.ran[stage] = [p.from, p.to];
    send({ t: "packet", u: turn.u, stage, ...p });
  }
  const newUtterance = (start = Date.now()): Turn => ({ u: ++utterances, start, ran: {} });
  const loads = (turn: Turn) =>
    setTimeout(() => {
      const found: Partial<Record<Stage, Load>> = {};
      for (const [stage, [from, to]] of Object.entries(turn.ran))
        found[stage as Stage] = loadBetween(from, to);
      send({ t: "loads", u: turn.u, found });
    }, 700);

  function heardFinal(text: string, ms?: number) {
    utter ??= newUtterance();
    const turn = utter;
    turn.end = Date.now();
    turn.stopped = Math.max(turn.start, turn.end - silence);
    packet(turn, "mic", {
      title: "Your voice",
      ms: turn.stopped - turn.start,
      from: turn.start,
      to: turn.stopped,
      facts: [
        ["You spoke for", s1(turn.stopped - turn.start)],
        ["Went to", "The server, over your network"],
      ],
    });
    packet(turn, "words", {
      title: "Speech to text",
      ms: turn.end - turn.stopped,
      text,
      from: turn.stopped,
      to: turn.end,
      facts: [
        ["Done by", "Parakeet, on the server"],
        ["Waited to be sure you'd finished", s1(silence)],
        ["Extra time to write it down", `${Math.round(ms ?? 0)} ms`],
      ],
    });
    handled = false;
    // The voice session decides next, in the same moment, whether these words count.
    setImmediate(() => {
      if (utter === turn) utter = undefined;
      if (handled || sampling.on()) return;
      const why = meaningful(text)
        ? "It sounded like the voice hearing itself."
        : "There was no real word in it.";
      packet(turn, "dropped", { title: "Dropped", text: why });
      const near = closest(text);
      misses?.add({ kind: "dropped", heard: text, why, closest: near }, turn.start, turn.end);
      note(`Speech to text wrote “${text}”, and it was dropped. ${why}`, "dropped");
    });
  }

  // What the speaking side reports.
  function spoke(m: SpeechReport) {
    if (!mouth || m.type !== "done" || mouth.sentences >= mouth.begun) return; // or not one of ours: it was cut off
    mouth.made += m.ms ?? 0;
    mouth.audio += m.audioMs ?? 0;
    mouth.sentences++;
    const { turn, at, part, after, said } = mouth;
    packet(turn, "sound", {
      title: "Text to speech",
      ms: mouth.made,
      from: at,
      to: Date.now(),
      by: speaker(),
      facts: [
        ["Done by", "Supertonic, on the server"],
        ["Voice", inTalk() ? `${voices.talk}, conversational` : `${voices.rule}, deterministic`],
        ...(said ? [["Said", said] as [string, string]] : []),
        ["Sentences", String(mouth.sentences)],
        ["Made", `${s1(mouth.audio)} of sound in ${s1(mouth.made)}`],
        ["First sound after", s1((mouth.first ?? Date.now()) - at)],
      ],
    });
    packet(turn, "played", {
      title: "Played on your device",
      ms: mouth.audio,
      by: speaker(),
      facts: [["Lasts", s1(mouth.audio)]],
    });
    loads(turn);
    if (!part || mouth.sentences < spokenSentences(part.text).length) return;
    part.whole = true;
    if (after) {
      mouth = undefined;
      after();
    } else {
      moreToHear();
      onward(turn);
    }
  }

  const open: OpenSocket = (url, headers) => {
    const socket = new WebSocket(url, { headers });
    const listening = url.endsWith("/listen");
    if (!listening) {
      // the brain's words in one voice, the page's own in the other
      const plain = socket.send.bind(socket) as (data: string | Buffer) => void;
      socket.send = (data: string | Buffer) => {
        const m = typeof data === "string" ? JSON.parse(data) : undefined;
        const voice = `supertonic-${inTalk() ? voices.talk : voices.rule}`;
        plain(m?.type === "speak" ? JSON.stringify({ ...m, voice }) : data);
      };
    }
    socket.on("message", (data, binary) => {
      if (binary) return;
      let m: SpeechReport;
      try {
        m = JSON.parse(String(data));
      } catch {
        return;
      }
      if (!listening) return spoke(m);
      if (m.type === "ready" && m.silence) silence = m.silence * 1000;
      if (m.type === "speech_start") {
        utter = newUtterance();
        send({
          t: "packet",
          u: utter.u,
          stage: "mic",
          title: "Your voice",
          live: true,
          facts: [["Now", "Listening to you"]],
        });
      }
      if (m.type === "final") heardFinal(String(m.text ?? "").trim(), m.ms);
    });
    return socket;
  };

  const tone = (kind: Tone) => send({ t: "tone", kind });
  /** Rounds of sound samples, which take the microphone while they go on. */
  const sampling = makeSampling({
    tell: (text) => tell({ u: 0, start: Date.now(), ran: {} }, text),
    play(pcm) {
      soundUntil = Math.max(soundUntil, Date.now()) + pcm.length / 48;
      browser.send(pcm);
    },
    hush: () => shush(),
    clear() {
      settle();
      queue.length = 0;
      if (running) dropping = brain?.turn;
    },
    voice: () => voicing(),
    writing: () => Boolean(utter),
    tone,
    send,
  });
  /** When a part has been read and another waits, or is still being written. */
  const moreToHear = () => {
    if (last && !last.all && (last.at + 1 < last.parts.length || last.coming)) tone("more");
  };

  // Reads out words that no model wrote.
  function tell(turn: Turn, text: string) {
    mouth = { turn, at: Date.now(), made: 0, audio: 0, sentences: 0, begun: 0, said: text };
    session?.sendResult("command", text, true);
  }

  const parts = (last: Reply) =>
    send({
      t: "parts",
      u: last.turn.u,
      parts: last.parts.map((p) => p.text),
      at: last.at,
      more: last.coming,
    });

  // Reads one part out: from memory when its sound was made before, otherwise as new speech.
  function playPart(turn: Turn, i: number) {
    const part = last?.parts[i];
    if (!last || !part) return;
    const now = Date.now();
    last.wanted = undefined;
    last.at = i;
    last.order.push({ i, from: Math.max(now, last.until) });
    parts(last);
    if (!part.whole) {
      part.chunks = [];
      part.said = [];
      mouth = { turn, at: now, made: 0, audio: 0, sentences: 0, begun: 0, part };
      return session?.sendResult("part", part.text, true);
    }
    const ms = part.chunks.reduce((sum, c) => sum + c.length, 0) / 48;
    mouth = undefined;
    last.until = replayUntil = Math.max(now, last.until) + ms;
    for (const chunk of part.chunks) browser.send(chunk);
    app?.said(part.said.join(" "));
    packet(turn, "played", {
      title: "Played from memory",
      ms,
      text: part.said.join(" "),
      by: last.own ? "page" : "brain",
      facts: [
        ["Part", `${i + 1} of ${last.parts.length}`],
        ["Lasts", s1(ms)],
        ["New speech made", "None"],
      ],
    });
    total(turn, Date.now(), "command");
    loads(turn);
    moreToHear();
    onward(turn);
  }

  // After "play all", each part starts the next.
  function onward(turn: Turn) {
    if (!last?.all) return;
    if (last.at + 1 < last.parts.length) playPart(turn, last.at + 1);
    else if (last.coming) last.wanted = { i: last.at + 1, turn };
  }

  // The voice stopped, or is about to move: go by the part that was really playing.
  function settle() {
    if (!last) return;
    last.at = last.order.findLast((o) => o.from <= Date.now())?.i ?? last.at;
    last.order = [{ i: last.at, from: 0 }];
    last.until = replayUntil = 0;
    last.all = false;
    last.wanted = undefined;
  }

  function go(turn: Turn, i: number, all = false) {
    if (!last) return tell(turn, "There is nothing to play yet.");
    if (i < 0) return tell(turn, "That was the first part.");
    if (i >= last.parts.length && !last.coming)
      return tell(turn, last.parts.length > 1 ? "That was the last part." : "That was all of it.");
    last.all = all;
    if (i < last.parts.length) playPart(turn, i);
    else last.wanted = { i, turn };
  }

  // A part tapped on the page. Sound still being made is finished quietly first, and kept.
  function tapped(i: number) {
    if (!last?.parts[i]) return;
    settle();
    send({ t: "cut" });
    const turn: Turn = { u: 0, start: Date.now(), ran: {} };
    if (mouth?.part && !mouth.part.whole) mouth.after = () => go(turn, i);
    else go(turn, i);
  }

  // `planner` is what the planner starts with. It alone may look into the log, through its functions.
  // The one place that decides whether Claude may be started. While hosted models are off, the planner gets the
  // strongest local model, and any other ask for Claude is refused: it returns false and changes nothing.
  function setBrain(wanted: Choice, planner?: { context: string }) {
    let next = wanted;
    if (next.brain === "claude" && !hostedOn()) {
      if (!planner) return false;
      next = { brain: "local", model: strongestLocal() };
    }
    brain?.close();
    queue.length = 0;
    answers = [];
    choice = next;
    marks = BRAINS[choice.brain].marks !== false;
    instructions = marks ? `${asked}\n\n${FORMAT}` : asked;
    if (planner) instructions += `\n\n${planner.context}`;
    if (choice.brain === "base") instructions = BASE_INSTRUCTIONS; // its work is the same in every call
    const ears = newEars();
    const made = makeBrain({
      ...choice,
      instructions,
      functions: planner && PLANNER,
      watch: (e) => ears.watch(e),
      state: (s) => ears.state(s),
    });
    brain = Object.assign(made, { ears });
    mode();
    return true;
  }

  // Passes on what the brain in this call does.
  function newEars(): Ears {
    const watch: Watch = (e) => {
      send({ t: "mind", n: turns, at: Date.now(), ...e });
      connections();
      if (e.tokens && brain?.turn) brain.turn.tokens = e.tokens;
      if (e.called && brain?.turn) brain.turn.calls = [...(brain.turn.calls ?? []), e.called];
    };
    // What the brain is really doing, for the page. Signs of life are passed on at most four times a second.
    const state: State = (s) => {
      const p = brain?.doing;
      if (!p || !brain?.turn) return;
      const changed = s.phase && s.phase !== p.phase;
      Object.assign(p, s);
      if (!changed && Date.now() - p.at < 250) return;
      p.at = Date.now();
      send({ t: "state", u: brain.turn.u, phase: p.phase, detail: p.detail, words: p.words });
    };
    return { watch, state };
  }

  // Takes up the chat this page left, if it is still the one that is asked for.
  function carryOn(left: Left, m: Extract<ToServer, { t: "start" }>) {
    const same = m.brain === "strict" || m.brain === left.choice.brain;
    const model = m.brain === "strict" || !m.model || m.model === left.choice.model;
    if (
      !same ||
      !model ||
      left.asked !== asked ||
      (left.choice.brain === "claude" && left.epoch !== hostedEpoch())
    ) {
      left.close();
      return false;
    }
    ({ brain, choice, instructions, turns, utterances, last } = left);
    Object.assign(left.brain.ears, newEars());
    marks = BRAINS[choice.brain].marks !== false;
    return true;
  }

  const thinking = () => brain;
  function mode() {
    if (strict) send({ t: "brain", label: "Deterministic", brain: "strict", other: choice.brain });
    else if (brain) send({ t: "brain", label: brain.label, ...choice });
    connections();
  }
  let told = "";
  /** Tells the page which models are connected and how full each is, if that changed. */
  function connections() {
    const brains = brain?.connected() ?? [];
    const now = JSON.stringify(brains);
    if (now === told) return;
    told = now;
    send({ t: "connected", brains });
  }

  // The switch at the top: the same call and the same chat, with or without a model listening.
  function setStrict(on: boolean, name: string) {
    if (on === strict) return;
    strict = on;
    if (!on) closeNote(true);
    if (!on && choice.brain === "echo" && canUse(name) && name !== "echo") {
      if (setBrain({ brain: name, model: modelOf(name) })) return;
      strict = true;
      note(HOSTED_OFF);
    }
    mode();
  }

  // Another brain, picked on the page during a call.
  function pick(name: string, model?: string) {
    if (name === "strict") return setStrict(true, name);
    if (!canUse(name)) return;
    const was = strict;
    strict = false;
    closeNote(true);
    if (setBrain({ brain: name, model })) return;
    strict = was;
    note(HOSTED_OFF);
    mode();
  }

  // A note stays open for a moment, so a pause for breath doesn't end it.
  function takeNote(turn: Turn, found: NoteStart, said: string) {
    noting = {
      turn,
      type: found.type,
      word: found.word,
      text: [found.text].filter(Boolean),
      said: [said],
      context: {
        brain:
          strict && choice.brain === "echo"
            ? "none"
            : `${choice.brain}${choice.model ? ` ${choice.model}` : ""}`,
        lastReply: last?.parts.map((p) => p.text),
        lastPartHeard: last ? last.at + 1 : undefined,
        justBefore: recent.slice(-6),
      },
    };
    if (!found.text) tell(turn, "Go ahead.");
    waitNote();
  }
  function waitNote() {
    if (!noting) return;
    clearTimeout(noting.timer);
    const wait = noting.text.length ? NOTE_MS : 10000;
    noting.timer = setTimeout(
      () => (utter && Date.now() - utter.start < 30000 ? waitNote() : closeNote()),
      wait,
    );
  }
  function closeNote(quietly = false) {
    if (!noting) return;
    const { turn, type, word, text, said, context, timer } = noting;
    clearTimeout(timer);
    noting = undefined;
    if (!text.length) {
      if (!quietly) tell(turn, "Nothing saved.");
      return;
    }
    saved = saveNote({ type, word, text: text.join(" "), said: said.join(" "), context });
    packet(turn, "noted", {
      title: `Saved: ${type}`,
      text: saved.text,
      raw: JSON.stringify(saved, null, 2),
      facts: [
        ["Saved in", "notes.jsonl, on the server"],
        ["Sent to a model", "No"],
      ],
    });
    send({ t: "noted" });
    if (!quietly) tell(turn, `${type.charAt(0).toUpperCase()}${type.slice(1)} saved.`);
  }

  // Deterministic, and nothing on the list matches: a tone, and nothing else changes.
  function missed(turn: Turn, said: string) {
    replayUntil = Math.max(replayUntil, soundUntil); // the voice plays on, so its echo still has to be known
    packet(turn, "missed", {
      title: "Not recognized",
      text: "No command matches these words, so nothing was done.",
      facts: [
        ["Played", "The misrecognition tone"],
        ["Sent to a model", "No"],
        ["Closest command", closest(said).say],
      ],
    });
    send({ t: "tone" });
  }

  function shush() {
    if (mouth)
      packet(mouth.turn, "cut", {
        title: "You talked over it",
        text: "The voice stopped so it could hear you.",
      });
    settle();
    mouth = undefined;
    soundUntil = 0;
    send({ t: "cut" });
  }

  // Reads out what a program gave, in parts like a reply. Nothing goes to a model.
  function readOwn(turn: Turn, texts: string[], list?: List, at = 0) {
    const parts = texts.map((text): Part => ({ text, chunks: [], said: [] }));
    last = { turn, own: true, list, parts, at, order: [], until: 0, coming: false, brainMs: 0 };
    playPart(turn, at);
  }
  async function runTool(turn: Turn, tool: Program) {
    looking = turn;
    queue.length = 0;
    if (running) dropping = brain?.turn;
    const from = Date.now();
    let found: Found | undefined;
    let why = "";
    try {
      found = await use(tool);
    } catch (error) {
      why = messageOf(error);
    }
    if (looking !== turn || !session) return; // you went on, or the call ended
    looking = undefined;
    packet(turn, found ? "looked" : "failed", {
      title: found ? "Your program answered" : "Your program failed",
      ms: Date.now() - from,
      text: found?.parts.join("\n") ?? why,
      facts: [
        ["Program", tool.command[0] ?? "None"],
        ["Sent to a model", "No"],
      ],
    });
    if (!found) return tell(turn, "That did not work. The page shows why.");
    const { items, parts } = found;
    if (items) readOwn(turn, parts, { items, parts });
    else tell(turn, parts.join(" "));
  }
  async function runTalon(turn: Turn, command: TalonCommand) {
    looking = turn;
    queue.length = 0;
    if (running) dropping = brain?.turn;
    const from = Date.now();
    let said = "";
    let why = "";
    try {
      said = await talon.run(command);
    } catch (error) {
      said = error instanceof TalonError ? error.say : "That did not work.";
      why = messageOf(error);
    }
    if (looking !== turn || !session) return; // you went on, or the call ended
    looking = undefined;
    packet(turn, why ? "failed" : "looked", {
      title: why ? "Talon did not run it" : "Ran by Talon",
      ms: Date.now() - from,
      text: why || said,
      facts: [["Sent to a model", "No"]],
    });
    tell(turn, said);
  }
  function openItem(turn: Turn, reply: Reply, list: List) {
    if (list.inside !== undefined) return go(turn, reply.at + 1);
    readOwn(turn, details(list.items[reply.at]), { ...list, inside: reply.at });
  }

  // An "agent" command: another level listens from now on, or a function is called here and now.
  function agent(turn: Turn, { id, number, words }: AgentCommand) {
    const name = id.slice("agent ".length);
    if (name === "strict") {
      strict = true;
      mode();
      return tell(turn, "Commands only.");
    }
    if (name === "base") {
      strict = false;
      setBrain({ brain: "base" });
      return tell(turn, "The base level is listening. It files what you say.");
    }
    if (words === "") return tell(turn, "Say it again with your words after it.");
    const how = ({ smart: "new", "smart context": "context", "smart search": "search" } as const)[
      name
    ];
    if (how) {
      const { context, say } = plannerStart(how, { number, words });
      strict = false;
      setBrain({ brain: "claude", model: config.smart.model }, { context });
      return tell(
        turn,
        hostedOn()
          ? say
          : `Hosted models are off, so the strongest local model is the planner. ${say}`,
      );
    }
    const [fn, args] =
      name === "search"
        ? ["search_log", { words }]
        : name === "note"
          ? ["record", { text: words, topic: INBOX }]
          : name === "read"
            ? ["read_topic", { topic: words }]
            : ["topics", {}];
    const { ok, text } = callFn(fn, args);
    packet(turn, ok ? "looked" : "failed", {
      title: `Called ${fn}`,
      text,
      raw: JSON.stringify(args),
      facts: [["Sent to a model", "No"]],
    });
    const lines = text.split("\n");
    if (lines.length > 1) readOwn(turn, lines);
    else tell(turn, text);
  }

  function obey(command: Command, turn: Turn) {
    packet(turn, "command", {
      title: `Command: ${command.say[0]}`,
      text: command.does,
      facts: [
        ["Matched", "Word for word, by the page"],
        ["Sent to a model", "No"],
      ],
    });
    settle();
    if (command.id.startsWith("agent ")) return agent(turn, command);
    if (isSample(command)) return sampling.obey(command);
    const where = showFor(command.id);
    if (where) return send({ t: "show", where });
    if ("call" in command) return void runTalon(turn, command as TalonCommand);
    const tool = config.tools[Number(command.id.match(/^tool (\d+)$/)?.[1])];
    if (tool) return void runTool(turn, tool);
    if (command.needs && last?.list) {
      if (command.id === "more") return openItem(turn, last, last.list);
      const { items, parts, inside = last.at } = last.list;
      return readOwn(turn, parts, { items, parts }, inside);
    }
    if (command.id === "next") return go(turn, (last?.at ?? 0) + 1);
    if (command.id === "previous") return go(turn, (last?.at ?? 0) - 1);
    if (command.id === "all") return go(turn, (last?.at ?? 0) + 1, true);
    if (command.id === "repeat") return go(turn, last?.at ?? 0);
    if (command.id === "quiet") {
      queue.length = 0;
      if (running) dropping = brain?.turn;
      answers = [];
      for (const ask of asks) ask.dropped = true;
      return send({ t: "cut" });
    }
    if (command.id === "scratch") {
      if (noting) {
        clearTimeout(noting.timer);
        noting = undefined;
        return tell(turn, "Dropped.");
      }
      if (!saved) return tell(turn, "There is no note to take back.");
      takeBack(saved.id);
      saved = undefined;
      send({ t: "noted" });
      return tell(turn, "Note taken back.");
    }
    if (command.id === "help")
      return tell(
        turn,
        `Start with suggestion, expectation, or unhappy to leave a note. You can also say go next, go previous, play all, repeat last, stop, how fast was that, next slide, zoom out, switch to ${app ? "first mate" : "Claude"}, or end call. Agent base, agent smart and agent commands change the level. Hosted on and hosted off allow or stop hosted models.${yours}${talon.commands().length ? " Your Talon commands work too." : ""}`,
      );
    if (command.id === "strict") {
      strict = true;
      mode();
      return tell(turn, "Commands only.");
    }
    if (command.id === "fresh" && choice.brain === "mate")
      return tell(turn, "Your first mate keeps its own conversation.");
    if (command.id === "mate") {
      if (!app) return tell(turn, "Your first mate is not on this call.");
      strict = false;
      if (choice.brain === "mate") mode();
      else setBrain({ brain: "mate" });
      return tell(turn, "Your first mate is listening now.");
    }
    if (command.id === "fresh") {
      setBrain(choice);
      return tell(turn, "Starting over.");
    }
    if (command.id === "local") {
      strict = false;
      setBrain({ brain: "local", model: modelOf("local") });
      return tell(turn, "A local model is thinking now.");
    }
    if (command.id === "tiny") {
      strict = false;
      setBrain({ brain: "tiny", model: modelOf("tiny") });
      return tell(turn, "The tiny model is thinking now.");
    }
    if (command.id === "hosted on" || command.id === "hosted off") {
      const on = command.id === "hosted on";
      update({ hosted: on });
      return tell(
        turn,
        on
          ? "Hosted models are on. Everything may be sent to them, the log included. Say hosted off to stop."
          : "Hosted models are off.",
      );
    }
    if (command.id === "claude") {
      const back = strict && choice.brain === "claude";
      const was = strict;
      strict = false;
      if (back) mode();
      else if (!setBrain({ brain: "claude", model: modelOf("claude") })) {
        strict = was;
        return tell(turn, HOSTED_OFF);
      }
      return tell(turn, "Claude is thinking now.");
    }
    if (command.id === "timing")
      return tell(
        turn,
        last?.total
          ? `You waited ${spokenSeconds(last.total)}. Thinking took ${spokenSeconds(last.brainMs)} of that.`
          : "Nothing to time yet.",
      );
    if (command.id === "end") return end();
  }

  // An answer goes into the running log, beside the words it answers.
  const heardBack = (turn: Turn, text: string, by?: string) =>
    logLine({ call: callId, u: turn.u, who: "voice", text, by, called: turn.calls });

  // From your last word to the first sound back.
  function total(turn: Turn, soundAt: number, who?: string) {
    if (turn.total || !turn.stopped) return;
    turn.total = soundAt - turn.stopped;
    send({
      t: "total",
      u: turn.u,
      ms: turn.total,
      brainMs: turn.readyMs ?? turn.brainMs,
      firstMs: turn.firstMs,
      who,
    });
  }

  async function think() {
    if (running) return;
    running = true;
    for (let next = queue.shift(); next && brain; next = queue.shift()) {
      const { request, turn } = next;
      const mine = brain;
      const n = ++turns;
      const started = Date.now();
      const earlier = [...mine.context];
      mine.turn = turn;
      send({
        t: "sent",
        n,
        keepsChat: mine.keepsChat,
        to: mine.label,
        instructions,
        earlier,
        earlierTurns: earlier.length / 2,
        latest: request,
      });
      packet(turn, "sent", {
        title: "Sent to the brain",
        ms: started - (turn.end ?? started),
        text: request,
        facts: [
          ["To", mine.label],
          ["Sent now", mine.keepsChat ? "Only these words" : "The whole chat"],
          [
            "Earlier turns",
            mine.keepsChat
              ? `${earlier.length / 2}, already in its chat`
              : String(earlier.length / 2),
          ],
        ],
        raw: JSON.stringify(
          {
            sentNow: request,
            [mine.keepsChat ? "alreadyInItsChat" : "alsoSentAgain"]: { instructions, earlier },
          },
          null,
          2,
        ).slice(0, 8000),
      });
      packet(turn, "brain", { title: "Thinking", live: true, facts: [["Done by", mine.label]] });
      try {
        let first: number | undefined;
        let sofar = "";
        let reading: Reply | undefined;
        // Speaks the first part as soon as it is whole, while the rest is still being written.
        const hear = (text: string, ended: boolean) => {
          const pieces = (marks ? text.split(BREAK) : text.split(/(?<=[^\d\s][.!?])\s+/)).map((p) =>
            p.trim(),
          );
          const done = (ended ? pieces : pieces.slice(0, -1)).filter(Boolean);
          if (!done.length || mine !== brain || (!reading && (queue.length || dropping === turn)))
            return;
          if (!reading) {
            turn.readyMs = Date.now() - started;
            speaking = { n, at: Date.now() };
            reading = last = {
              turn,
              parts: [],
              at: 0,
              order: [],
              until: 0,
              coming: true,
              brainMs: turn.readyMs,
            };
          }
          const had = reading.parts.length;
          for (const text of done.slice(had)) reading.parts.push({ text, chunks: [], said: [] });
          if (ended) reading.coming = false;
          if (had === reading.parts.length && !ended) return;
          const wanted = reading.wanted;
          if (!had) playPart(turn, 0);
          else if (wanted && reading.parts[wanted.i]) playPart(wanted.turn, wanted.i);
          else if (wanted && ended) {
            reading.wanted = undefined;
            if (!reading.all) tell(wanted.turn, "That was the last part.");
          } else parts(reading);
        };
        const doing: Doing = { at: 0, words: 0 };
        mine.doing = doing;
        const reply = await mine.reply(request, (piece) => {
          turn.firstMs = first ??= Date.now() - started;
          sofar += piece;
          hear(sofar, false);
          doing.words = sofar.split(/\s+/).filter(Boolean).length;
          send({ t: "delta", n, piece });
        });
        mine.doing = undefined;
        if (mine !== brain) continue;
        const done = Date.now();
        const k = turn.tokens;
        turn.brainMs = done - started;
        turn.firstMs = first ?? turn.brainMs;
        const facts: Fact[] = [
          ["Done by", mine.label],
          ["First words after", s1(turn.firstMs)],
          ["All of it after", s1(turn.brainMs)],
        ];
        if (k?.cached !== undefined)
          facts.push(
            ["New tokens read", String(k.read - k.cached)],
            ["Reread from the cache", String(k.cached)],
          );
        else if (k) facts.push(["Tokens read", String(k.read)]);
        if (k)
          facts.push([
            "Tokens written",
            `${k.wrote}${k.thinking ? `, ${k.thinking} of them thinking` : ""}`,
          ]);
        if (k?.perSecond)
          facts.push(["Writing speed", `${k.perSecond.toFixed(0)} tokens a second`]);
        if (k?.loadMs && k.loadMs > 500) facts.push(["Loading the model", s1(k.loadMs)]);
        if (turn.calls) facts.push(["Functions called", turn.calls.map((c) => c.name).join(", ")]);
        packet(turn, "brain", {
          title: "Thinking",
          ms: turn.brainMs,
          from: started,
          to: done,
          facts,
        });
        hear(reply, true);
        const spoken = reading as Reply | undefined; // hear() sets it
        const newer = !spoken;
        packet(turn, "reply", {
          title: "The reply",
          text: reply
            .split(BREAK)
            .map((p) => p.trim())
            .join("\n\n"),
          raw: reply,
          facts: spoken
            ? [
                ["Parts", String(spoken.parts.length)],
                ["First part ready after", s1(spoken.brainMs)],
              ]
            : [["Read out", "No, you had moved on"]],
        });
        send({ t: "reply", n, reply, first, whole: turn.brainMs, newer });
        heardBack(turn, inParts(reply).join(" "), mine.label);
        loads(turn);
      } catch (error) {
        const busy = error instanceof BusyError;
        const why = messageOf(error);
        mine.doing = undefined;
        if (last?.turn === turn) last.coming = false;
        if (mine !== brain) continue;
        packet(turn, "brain", {
          title: busy ? "Gave up waiting" : "Stopped",
          ms: Date.now() - started,
          facts: [["Done by", mine.label]],
        });
        packet(turn, "failed", {
          title: busy ? "The model was busy" : "The brain failed",
          text: why,
        });
        send({ t: "reply", n, reply: "", error: why });
        tell(
          turn,
          busy
            ? `That model is busy with other work.${hostedOn() ? " Say switch to Claude to keep talking." : ""}`
            : "That did not finish. Something went wrong on my side.",
        );
      }
    }
    running = false;
  }

  // The first mate can hold several requests at once, so nothing here waits for it.
  async function askMate(said: string, turn: Turn) {
    const mine = brain;
    if (!app || !mine) return;
    const n = ++turns;
    const started = Date.now();
    const facts: Fact[] = [["Done by", mine.label]];
    asks.add(turn);
    send({
      t: "sent",
      n,
      keepsChat: true,
      to: mine.label,
      instructions: "Its own, in the app that holds this call.",
      earlier: [],
      earlierTurns: 0,
      latest: said,
    });
    packet(turn, "sent", {
      title: "Sent to your first mate",
      ms: started - (turn.end ?? started),
      text: said,
      facts: [
        ["Sent now", "Only these words"],
        ["Goes through", "The app that holds this call"],
      ],
    });
    packet(turn, "brain", { title: "Working", live: true, facts });
    const { outcome = "answered", text, speak } = await app.ask(said);
    asks.delete(turn);
    if (mine !== brain) return;
    const took = Date.now() - started;
    turn.readyMs = turn.firstMs = turn.brainMs = took;
    packet(turn, "brain", {
      title: "Working",
      ms: took,
      from: started,
      to: Date.now(),
      facts: [...facts, ["Answer after", s1(took)]],
    });
    if (outcome === "failed")
      packet(turn, "failed", {
        title: "Your first mate could not finish",
        text: "The app says that the request failed.",
      });
    answered(turn, UNDONE[outcome] ?? text, speak !== false && !turn.dropped, n);
  }
  function answered(turn: Turn, reply: string, aloud: boolean, n?: number) {
    const parts = inParts(reply);
    packet(turn, "reply", {
      title: "The reply",
      text: parts.join("\n\n"),
      raw: reply,
      facts: aloud ? [["Parts", String(parts.length)]] : [["Read out", "No, you had moved on"]],
    });
    if (n) send({ t: "reply", n, reply: parts.join(" "), whole: turn.brainMs, newer: !aloud });
    heardBack(turn, parts.join(" "), brain?.label);
    loads(turn);
    if (!aloud || !parts.length) return;
    answers.push({ turn, parts });
    readAnswer();
  }
  // The answer to a request that the app had said would take longer.
  function late({ request, text, speak }: Omit<Extract<FromApp, { type: "earlier" }>, "type">) {
    if (choice.brain !== "mate" || !session) return;
    const turn = newUtterance();
    packet(turn, "words", {
      title: "Asked earlier",
      text: request,
      facts: [["Answered", "Just now"]],
    });
    answered(turn, text, speak !== false);
  }
  // Whether the voice is still to be heard.
  function voicing() {
    const now = Date.now();
    const making = mouth && (mouth.begun ? mouth.sentences < mouth.begun : now - mouth.at < 5000);
    return Boolean(making) || now < Math.max(soundUntil, replayUntil) + 300;
  }
  // Whether you or the voice are talking, or about to.
  function talking() {
    const you = utter && Date.now() - utter.start < 30000;
    const busy = noting || sampling.on() || clicks?.state() === "dictating";
    return Boolean(voicing() || you || busy);
  }
  // Reads the next answer out once it is quiet.
  function readAnswer() {
    clearTimeout(answerTimer);
    if (!session) return;
    const next = talking() ? undefined : answers.shift();
    if (next) {
      last = {
        turn: next.turn,
        parts: next.parts.map((text) => ({ text, chunks: [], said: [] })),
        at: 0,
        order: [],
        until: 0,
        coming: false,
        brainMs: next.turn.brainMs ?? 0,
      };
      playPart(next.turn, 0);
    }
    if (answers.length) answerTimer = setTimeout(readAnswer, 200);
  }

  const events: VoiceEvents = {
    heard(text) {
      const now = Date.now();
      if (
        (utter?.start ?? now) < replayUntil + ECHO_MS &&
        !isCommand(text) &&
        isEcho(text, [...lately, ...(last?.parts.flatMap((p) => p.said) ?? [])])
      ) {
        held = false;
        return;
      } // the replay, heard by the mic
      handled = true;
      if (now < replayUntil) {
        if (strict) held = true;
        else {
          settle();
          send({ t: "cut" });
        }
      }
      send({ t: "heard", text });
    },
    said(text) {
      app?.said(text.trim());
      lately.push(text.trim());
      lately.splice(0, lately.length - 12);
      if (mouth) mouth.begun++;
      if (mouth?.part) {
        mouth.part.said.push(text.trim());
        send({ t: "said", text: text.trim(), by: speaker() });
      }
    },
    audio(pcm) {
      if (mouth && !mouth.first) {
        mouth.first = Date.now();
        total(mouth.turn, mouth.first, mouth.turn === last?.turn ? brain?.label : "command");
        if (last && mouth.turn === last.turn) last.total = mouth.turn.total;
      }
      if (speaking && mouth?.part) {
        send({ t: "sound", n: speaking.n, ms: Date.now() - speaking.at });
        speaking = undefined;
      }
      mouth?.part?.chunks.push(pcm);
      if (mouth?.after) return; // being finished quietly
      soundUntil = Math.max(soundUntil, Date.now()) + pcm.length / 48;
      if (mouth?.part && last) last.until = Math.max(last.until, Date.now()) + pcm.length / 48;
      if (browser.readyState === 1) browser.send(pcm);
    },
    cut() {
      if (strict && !sampling.on()) held = true;
      else shush();
    }, // in Deterministic, only a real command stops the voice
    work(request) {
      if (!handled) return; // an echo of a replay
      const turn = utter ?? newUtterance();
      if (
        commandFor(request.request)?.id !== "end" &&
        sampling.takes(request.request, turn.start)
      ) {
        held = false;
        return packet(turn, "noted", {
          title: "Part of a sample",
          text: request.request,
          facts: [["Sent to a model", "No"]],
        });
      }
      if (!clicks?.dictates) return route(request.request, turn);
      held = false;
      packet(turn, "noted", {
        title: "Added to the draft",
        text: request.request,
        facts: [["Sent to a model", "Not until you submit"]],
      });
      tone("passed");
      clicks.words(request.request);
    },
    closed(why) {
      note(`The speech server ended the call (${why}).`, "error");
      end();
    },
  };

  // Words that count: a command, a note, or something for the brain.
  function route(said: string, turn: Turn, submitted = false) {
    looking = undefined;
    const match = commandFor(said) ?? samplesFor(said) ?? agentFor(said) ?? talon.match(said); // the page's own words come first
    void talon.refresh(30000); // so an edit to a .talon file is picked up
    const command = match?.needs && !last?.list ? undefined : match;
    const over = held;
    held = false;
    const was = (became: string, kind: LogLine["kind"] = "command") => {
      recent.push({ said, became });
      recent = recent.slice(-6);
      misses?.followed({ said, became }, became !== "not recognized");
      logLine({ call: callId, u: turn.u, who: "you", text: said, kind });
    };
    if (command) {
      if (over) shush();
      if (command.id !== "scratch") closeNote(true);
      was(`command: ${command.say[0]}`);
      if (command.id !== "end") tone("passed"); // ending has a tone of its own
      return obey(command, turn);
    }
    if (strict) {
      const found = noting ? undefined : noteFor(said);
      if (found) {
        if (over) shush();
        tone("passed");
        takeNote(turn, found, said);
        return was(`note: ${found.type}`, "note");
      }
      if (noting) {
        if (over) shush();
        noting.text.push(said);
        noting.said.push(said);
        tone("passed");
        waitNote();
        return was("more of the note", "note");
      }
      was("not recognized", "missed");
      misses?.add({ kind: "not a command", heard: said, closest: closest(said) }, turn.start);
      return missed(turn, said);
    }
    was("sent to the brain", "talk");
    if (!submitted) tone("passed"); // a submitted draft has had its own tone
    if (almostCommand(said))
      misses?.add({ kind: "close to a command", heard: said, closest: closest(said) }, turn.start);
    if (choice.brain === "mate") return void askMate(said, turn);
    queue.push({ request: said, turn });
    void think();
  }

  // A turn that a click or a button begins, all at once.
  function clicked() {
    const turn = newUtterance();
    turn.end = turn.stopped = turn.start;
    return turn;
  }
  function step(id: "next" | "previous" | "repeat") {
    const command = COMMANDS.find((c) => c.id === id);
    if (!last || !command) return;
    shush();
    obey(command, clicked());
  }
  const byClick = {
    start() {
      shush();
      queue.length = 0;
      if (running) dropping = brain?.turn;
    },
    submit(text: string) {
      const turn = clicked();
      packet(turn, "words", {
        title: "Your draft",
        text,
        facts: [["Submitted with", "A click or a button"]],
      });
      route(text, turn, true);
    },
    next: () => step("next"),
    previous: () => step("previous"),
    repeat: () => step("repeat"),
  };

  // The page went away. Its chat waits, unless a reply was still being written.
  function gone() {
    if (brain && chat && !running) {
      const mine = brain;
      parking.leave(chat, {
        brain,
        choice,
        asked,
        epoch: hostedEpoch(),
        instructions,
        turns,
        utterances,
        last,
        close: () => mine.close(),
      });
      brain = undefined;
    }
    end();
  }
  // Switching off ends the hosted chat now, whoever switched it: a local model takes the call from there.
  let wasHosted = hostedOn();
  const stopWatchingHosted = onPicks((now) => {
    const switchedOn = now.hosted && !wasHosted;
    wasHosted = now.hosted;
    if (switchedOn) tone("hosted");
    if (now.hosted || !brain || choice.brain !== "claude") return;
    note(HOSTED_OFF);
    setBrain({ brain: "local", model: modelOf("local") });
  });
  function end() {
    stopWatchingHosted();
    closeNote(true);
    sampling.stop();
    clearTimeout(answerTimer);
    answers = [];
    clicks?.close();
    clicks = undefined;
    misses?.close();
    misses = undefined;
    session?.close();
    brain?.close();
    session = brain = mouth = last = utter = undefined;
    queue.length = 0;
    unwatch?.();
    send({ t: "ended" });
  }

  async function start(m: Extract<ToServer, { t: "start" }>) {
    if (session || brain) return;
    asked = String(m.instructions ?? "").slice(0, 4000);
    chat = String(m.chat ?? "").slice(0, 64);
    void talon.refresh(5000);
    turns = 0;
    const from = Date.now();
    try {
      unwatch = watchLoad((now) => send({ t: "load", now }));
      note(
        "Starting speech to text and text to speech on the server. The first start takes up to half a minute.",
      );
      strict = m.brain === "strict";
      const known = /^[MF][1-5]$/;
      for (const k of ["talk", "rule"] as const) {
        const voice = m.voices?.[k];
        if (voice && known.test(voice)) voices[k] = voice;
      }
      const left = parking.take(chat);
      const kept = Boolean(left && carryOn(left, m));
      send({ t: "chat", kept });
      const fallback = app ? "mate" : "echo";
      if (kept) mode();
      else if (!setBrain({ brain: canUse(m.brain) ? m.brain : fallback, model: m.model })) {
        note(HOSTED_OFF);
        setBrain({ brain: "local", model: modelOf("local") });
      }
      // A first mate or a local model does not send words to a hosted one, so only these calls begin with the tone.
      if (hostedOn() && (choice.brain === "claude" || choice.brain === "base")) tone("hosted");
      const server = await speech.ready();
      const opened = await openLocalVoice({ server, events, open, keep: isCommand });
      const thinker = thinking();
      if (!thinker || browser.readyState !== 1) return opened.close(); // the call ended meanwhile
      session = opened;
      const listen = m.listen === "clicks" ? "clicks" : "open";
      misses = watchMisses(
        () => ({ brain: strict ? "strict" : choice.brain, model: choice.model, listen }),
        () => send({ t: "miss" }),
      );
      const dictates = m.listen === "clicks";
      if (dictates || config.clicks.command.length)
        clicks = makeClicks({
          dictates,
          send,
          act: byClick,
          speak: (pcm) => opened.sendAudio(pcm),
          busy: () => Boolean(utter),
          counted: (sound, did) =>
            misses?.followed({ sound, became: did ?? "nothing" }, Boolean(did)),
          almost(heard, prob) {
            misses?.add({ kind: "almost a sound", heard, prob }, Date.now() - 1000);
          },
          draft: String(m.draft ?? "").slice(0, 8000),
          boost: [1, 2, 4, 8].find((n) => n === m.boost) ?? 1,
        });
      send({
        t: "ready",
        brain: strict ? "Deterministic" : thinker.label,
        ms: Date.now() - from,
      });
      tone("begin");
      if (kept && last) parts(last);
    } catch (error) {
      note(`Could not start: ${messageOf(error)}`, "error");
      end();
    }
  }

  browser.on("message", (data, binary) => {
    if (binary) misses?.audio(data as Buffer);
    if (binary && sampling.on()) {
      // A detector would take the sounds of a round for clicks. The words are still heard, so that they can end it.
      sampling.audio(data as Buffer);
      return session?.sendAudio(data as Buffer);
    }
    if (binary) return clicks ? clicks.audio(data as Buffer) : session?.sendAudio(data as Buffer);
    let m: ToServer;
    try {
      m = JSON.parse(String(data));
    } catch {
      return;
    }
    if (m.t === "start") void start(m);
    if (m.t === "stop") end();
    if (m.t === "sample" && session) sampling.press(m);
    if (m.t === "go" && !sampling.on()) tapped(m.i);
    if (m.t === "strict" && brain) setStrict(Boolean(m.on), m.brain);
    if (m.t === "use" && brain) pick(m.brain, m.model);
    if (m.t === "press" && !sampling.on()) {
      misses?.followed({ button: m.do }, true);
      clicks?.press(m.do);
    }
    if (m.t === "draft") clicks?.edit(String(m.text).slice(0, 8000));
  });
  browser.on("close", app ? end : gone); // an app that hangs up ends its call
  return { late };
}
