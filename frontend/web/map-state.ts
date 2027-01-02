// What the Map view shows: what each piece of the voice system is doing, worked out from what the server says in a call.
// Plain data, with no page behind it. map.ts draws it.
import type { Connected, Phase, ToPage } from "../../contract/messages.ts";
import { LADDER, PIECES, type Piece, type Rung, rungOf } from "./map-graph.ts";

/** Something that goes along a line of the picture. */
export type Move = [from: Piece, to: Piece];
export type Shown = {
  /** At work at this moment. */
  live: boolean;
  /** Something went wrong here, or stopped here. */
  warn: boolean;
  /** Not in use, like a brain that is not connected. */
  off: boolean;
  /** What it did last, or does now. */
  now: string;
  /** The last few things it did, newest first. */
  trail: { at: number; text: string }[];
};

const TRAIL = 4;
const LOUD = 0.02; // of the microphone, as the page's own light for it
const BEAT = 450; // ms between two dots of a stream
const DOING: Record<Phase, string> = {
  line: "In line",
  loading: "Loading",
  asked: "Asked",
  reading: "Reading",
  thinking: "Thinking",
  writing: "Writing",
};
const TONES: Record<string, string> = {
  missed: "no match",
  passed: "words taken",
  more: "more to hear",
  begin: "the call is on",
  end: "the call is over",
  hosted: "hosted models are on",
};
const seconds = (ms = 0) => `${(ms / 1000).toFixed(1)} s`;

export function makeMap() {
  const pieces = Object.fromEntries(
    PIECES.map((id) => [id, { live: false, warn: false, off: false, now: "", trail: [] }]),
  ) as unknown as Record<Piece, Shown>;
  const rungs = LADDER.map((rung) => rung.id);
  const gauges: Partial<Record<Rung, Connected>> = {};
  /** What was heard as words, and what a command took: by the number of the thing said. */
  const heard = new Set<number>();
  const commands = new Set<number>();
  const beats = new Map<string, number>();
  let noiseAt = 0;
  let talking = false;
  let playing = false;
  let playsUntil = 0;
  for (const id of rungs) pieces[id].off = true;
  pieces.noise.off = true;

  function say(id: Piece, text: string, at: number, how: { live?: boolean; warn?: boolean } = {}) {
    const piece = pieces[id];
    piece.live = how.live ?? false;
    piece.warn = how.warn ?? false;
    piece.now = text;
    if (!text || piece.trail[0]?.text === text) return;
    piece.trail = [{ at, text }, ...piece.trail].slice(0, TRAIL);
  }
  /** At most one dot each beat, for what goes on all the time. */
  function stream(from: Piece, to: Piece, at: number): Move[] {
    const key = `${from} ${to}`;
    if (at - (beats.get(key) ?? 0) < BEAT) return [];
    beats.set(key, at);
    return [[from, to]];
  }
  const front = () => rungs.find((id) => gauges[id]?.front);
  /** Words that were spoken go from the sound model into the matcher. A mouth sound or a button does not. */
  const matched = (u: number): Move[] => (heard.has(u) ? [["sound", "matcher"]] : []);

  function connect(brains: Connected[]) {
    for (const id of rungs) {
      const mine = brains.filter((one) => rungOf(one) === id);
      const next = mine.find((one) => one.front) ?? mine.at(-1);
      if (next?.model !== gauges[id]?.model) pieces[id].now = next?.model ?? "";
      gauges[id] = next;
      pieces[id].off = !next;
    }
  }

  function packet(m: Extract<ToPage, { t: "packet" }>, at: number): Move[] {
    const { u, stage, title, text = "", ms } = m;
    const rung = front();
    if (stage === "mic") {
      if (!m.live) say("mic", `You spoke for ${seconds(ms)}`, at);
      else say("sound", "Listening", at, { live: true });
      return m.live ? [["mic", "sound"]] : [];
    }
    if (stage === "words") {
      if (title === "Asked earlier") return []; // an answer that took long, to words from before
      heard.add(u);
      say("sound", text ? `“${text}”` : "A sound with no words", at);
      return [];
    }
    if (stage === "dropped") say("sound", `Dropped. ${text}`, at, { warn: true });
    if (stage === "noted") {
      if (!title.startsWith("Saved")) say("sound", title, at);
      else {
        say("matcher", "Matched a note", at);
        say("actions", title, at);
        return [...matched(u), ["matcher", "actions"]];
      }
    }
    if (stage === "command") {
      commands.add(u);
      const words = title.replace(/^Command: /, "");
      say("actions", text || words, at);
      if (!heard.has(u)) return [];
      say("matcher", `Matched “${words}”`, at);
      return [...matched(u), ["matcher", "actions"]];
    }
    if (stage === "missed") {
      say("matcher", "No match, so nothing was done", at, { warn: true });
      return matched(u);
    }
    if (stage === "looked") say("actions", text || title, at);
    if (stage === "failed") {
      const where = commands.has(u) ? "actions" : "agent";
      say(where, `${title}. ${text}`, at, { warn: true });
      if (where === "agent" && rung) say(rung, title, at, { warn: true });
    }
    if (stage === "sent") {
      say("matcher", "No match, so it passes through", at);
      say("agent", text, at, { live: true });
      return [...matched(u), ["matcher", "agent"]];
    }
    if (stage === "brain") {
      if (m.live) pieces.agent.live = true;
      if (!rung) return [];
      say(rung, m.live ? DOING.asked : `${title}: ${seconds(ms)}`, at, { live: m.live });
      return [m.live ? ["agent", rung] : [rung, "agent"]];
    }
    if (stage === "reply") say("agent", text, at);
    if (stage === "sound") {
      const by = m.by === "page" ? "actions" : "tts";
      if (by === "tts") say("tts", `${title}, in ${seconds(ms)}`, at);
      return [[by, "out"]];
    }
    if (stage === "played") {
      playsUntil = Math.max(playsUntil, at + (ms ?? 0));
      say("out", `Plays ${seconds(ms)} of ${m.by === "page" ? "its own words" : "the reply"}`, at);
      return text ? [[m.by === "page" ? "actions" : "tts", "out"]] : []; // from memory: no new speech was made
    }
    if (stage === "cut") {
      playsUntil = 0;
      say("out", "You talked over it", at, { warn: true });
    }
    return [];
  }

  function take(m: ToPage, at: number): Move[] {
    if (m.t === "packet") return packet(m, at);
    if (m.t === "connected") connect(m.brains);
    if (m.t === "brain") {
      for (const id of rungs) pieces[id].live = false; // whatever it was asked, nobody waits for that now
      pieces.agent.off = m.brain === "strict";
      say("agent", m.brain === "strict" ? "Commands only" : m.label, at);
    }
    if (m.t === "state") {
      const rung = front();
      if (rung && m.phase) say(rung, DOING[m.phase], at, { live: true });
    }
    if (m.t === "delta") {
      const rung = front();
      return rung ? stream(rung, "agent", at) : [];
    }
    if (m.t === "said") {
      if (m.by === "page") {
        say("actions", m.text, at);
        return [];
      }
      say("tts", m.text, at, { live: true });
      return [["agent", "tts"]];
    }
    if (m.t === "noise") {
      noiseAt = at;
      const name = m.name.replaceAll("-", " ");
      const did = m.did ? `${name}: ${m.did}` : name;
      say("noise", m.near ? `Almost a ${name}` : did, at, { warn: m.near });
      return [["mic", "noise"]];
    }
    if (m.t === "tone") {
      const kind = m.kind ?? "missed";
      say("out", `Tone: ${TONES[kind] ?? kind}`, at);
      return !(kind in TONES) && at - noiseAt < 1000 ? [["noise", "out"]] : [];
    }
    if (m.t === "cut") playsUntil = 0;
    if (m.t === "ended") rest();
    return [];
  }

  /** The call is over: nothing works, and no brain is connected. What was said stays. */
  function rest() {
    connect([]);
    playsUntil = 0;
    talking = playing = false;
    for (const id of PIECES) pieces[id].live = false;
    pieces.agent.off = false;
  }

  return {
    pieces,
    gauges,
    front,
    take,
    rest,
    /** How loud the microphone is now. */
    hears(level: number, at: number): Move[] {
      talking = level > LOUD;
      if (!talking) return [];
      return [
        ...stream("mic", "sound", at),
        ...(pieces.noise.off ? [] : stream("mic", "noise", at)),
      ];
    },
    /** Whether the page itself plays sound. */
    plays(on: boolean) {
      playing = on;
    },
    /** Whether the server listens for sounds from your mouth. */
    listens(on: boolean) {
      pieces.noise.off = !on;
      pieces.noise.now ||= on ? "" : "No detector is set";
    },
    /** Brings what depends on the clock up to date, and says when to look again. */
    tick(at: number) {
      pieces.mic.live = talking;
      pieces.out.live = playing || at < playsUntil;
      return playsUntil > at ? playsUntil - at : undefined;
    },
    /** An empty picture, for a new chat. */
    clear() {
      rest();
      heard.clear();
      commands.clear();
      for (const id of PIECES) {
        if (id !== "noise" || !pieces.noise.off) pieces[id].now = "";
        pieces[id].warn = false;
        pieces[id].trail = [];
      }
    },
  };
}

/** How full a context is, in words and as a share of it. */
export function fullness({ used, room }: Connected) {
  const k = (n: number) => (n < 1000 ? String(n) : `${Math.round(n / 1000)}k`);
  if (used === undefined) return { text: "Context: nothing yet", share: 0 };
  if (!room) return { text: `Context: ${k(used)} tokens`, share: undefined };
  const share = Math.min(1, used / room);
  const percent = share > 0 && share < 0.01 ? "under 1" : String(Math.round(share * 100));
  return { text: `${percent}% of ${k(room)}`, share };
}
