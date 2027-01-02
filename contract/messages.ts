// What the page and the server say to each other during a call.

import type { Sampling } from "./samples.ts";
import type { Tone } from "./tones.ts";

/** One hand-over in a call, drawn as an icon. */
export type Stage =
  | "mic"
  | "words"
  | "dropped"
  | "missed"
  | "noted"
  | "command"
  | "looked"
  | "sent"
  | "brain"
  | "failed"
  | "reply"
  | "sound"
  | "played"
  | "cut";

/** Where a spoken command goes on the page: a slide on, back, out to all of them, in again, or to a section. */
export type Show =
  | "next"
  | "previous"
  | "out"
  | "in"
  | "flow"
  | "steps"
  | "map"
  | "sounds"
  | "voice"
  | "mind"
  | "files"
  | "setup";

/** Whose words the voice speaks: a brain's, or the page's own, which no model wrote. */
export type Speaker = "brain" | "page";

export type Fact = [name: string, value: string];

/** What a stage carried. The page keeps the newest for each stage of an utterance `u`. */
export type Packet = {
  t: "packet";
  u: number;
  stage: Stage;
  title: string;
  live?: boolean;
  ms?: number;
  from?: number;
  to?: number;
  text?: string;
  raw?: string;
  facts?: Fact[];
  /** With "sound" and "played". */
  by?: Speaker;
};

/** What a brain is doing until its words come. */
export type Phase = "line" | "loading" | "asked" | "reading" | "thinking" | "writing";

/**
 * "mate" is the first mate behind an app that holds the call, and is there only on such a call.
 * "base" files what you say, by calling functions.
 */
export type BrainId = "claude" | "base" | "local" | "tiny" | "mate" | "echo";
/** What answers: a brain, or in Deterministic nothing but the listed commands. */
export type Answerer = BrainId | "strict";
export type Brains = Record<BrainId, { name: string; models: string[]; marks?: boolean }>;

/** A model that a call is connected to, and how full its context was after its last answer. Both are in tokens. */
export type Connected = {
  brain: BrainId;
  model: string;
  /** The one that is asked now. Another can be connected beside it, like the base level's stand-in. */
  front: boolean;
  used?: number;
  room?: number;
};

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export type Tokens = {
  read: number;
  wrote: number;
  cached?: number;
  thinking?: number;
  perSecond?: number;
  loadMs?: number;
};

export type Tool = "speech" | "claude" | "ollama";
/** How busy the server was while something ran. */
export type Load = { cpu: number; gpu: number; cores: number; tools: Record<Tool, number> };
/** How busy the server is now. JSON turns a graphics reading that failed into null. */
export type LoadNow = {
  from: number;
  at: number;
  cpu?: number;
  gpu: number | null;
  memoryUsed: number;
  memoryAll: number;
  cores: number;
  tools: Partial<Record<Tool, { cores: number; memory: number }>>;
};

export type Voices = { talk: string; rule: string };

/** Your picks, which the server keeps: the same on every page, and how a call that another app holds begins. */
export type Picks = {
  /** Absent until you pick: a page's own call then asks Claude while hosted models are on and a local model while they are off, and an app's call its first mate. */
  brain?: Answerer;
  /** The model picked for each brain that has some. */
  models: Partial<Record<BrainId, string>>;
  /** Whether a hosted model may be used. Off unless you turn it on, and on until you turn it off. */
  hosted: boolean;
  listen: "open" | "clicks";
  boost: number;
  voices: Voices;
  instructions: string;
};
/** Both ways on `/picks`. A page sends only what changed, and the server tells every page all of it. */
export type PicksMessage = { t: "picks"; picks: Picks };

export type ToPage =
  | Packet
  | Sampling
  | { t: "note"; kind: string; text: string }
  /** `listen` comes only on a call that another app holds, since the page did not choose it. */
  | { t: "ready"; brain: string; ms: number; listen?: "open" | "clicks" }
  /** Whether this carries on the chat that the page left. It comes before the brain. */
  | { t: "chat"; kept: boolean }
  /** `other` is the brain behind "strict", which the switch goes back to. */
  | { t: "brain"; label: string; brain: Answerer; other?: BrainId; model?: string }
  /** Every model this call is connected to, each time that or a context changes. */
  | { t: "connected"; brains: Connected[] }
  | { t: "load"; now: LoadNow }
  | { t: "loads"; u: number; found: Partial<Record<Stage, Load>> }
  | { t: "parts"; u: number; parts: string[]; at: number; more: boolean }
  | { t: "state"; u: number; phase?: Phase; detail?: string; words: number }
  | { t: "total"; u: number; ms: number; brainMs?: number; firstMs?: number; who?: string }
  | { t: "mind"; n: number; at: number; title: string; text?: string; raw?: string }
  | {
      t: "sent";
      n: number;
      keepsChat?: boolean;
      to: string;
      instructions: string;
      earlier: ChatMessage[];
      earlierTurns: number;
      latest: string;
    }
  | { t: "delta"; n: number; piece: string }
  | {
      t: "reply";
      n: number;
      reply: string;
      error?: string;
      first?: number;
      whole?: number;
      newer?: boolean;
    }
  | { t: "sound"; n: number; ms: number }
  | { t: "heard"; text: string }
  | { t: "said"; text: string; by?: Speaker }
  | { t: "tone"; kind?: ClickAct | Tone }
  | { t: "clicks"; state: ClickState; draft: string; writing: boolean }
  | { t: "noise"; name: string; near: boolean; power?: number; prob?: number; did?: ClickAct }
  /** You said where to go on the page. */
  | { t: "show"; where: Show }
  /** With "sampled", the list of samples has changed. */
  | { t: "cut" | "noted" | "miss" | "sampled" | "ended" };

/** What a page hears that is in no call of its own. In a call that another app holds, all of `ToPage` as well. */
export type ToWatcher =
  | { t: "joined"; on: boolean }
  | { t: "level"; level: number }
  /** `ago` is how many milliseconds ago it happened, when that was before the page joined. */
  | (ToPage & { ago?: number });

export type ToServer =
  | {
      t: "start";
      brain: string;
      model?: string;
      voices?: Partial<Voices>;
      instructions?: string;
      /** The chat to carry on, if the server still has it. The page makes up the name. */
      chat?: string;
      /** Words that were waiting to be submitted. */
      draft?: string;
      /** Whether your words count all the time, or only between clicks. */
      listen?: "open" | "clicks";
      /** How much louder the click detector hears the microphone. */
      boost?: number;
    }
  | { t: "stop" }
  | { t: "go"; i: number }
  /** Only commands, or `brain` as well, from now on in this call. */
  | { t: "strict"; on: boolean; brain: string }
  /** Another brain, from now on in this call. */
  | { t: "use"; brain: string; model?: string }
  | { t: "press"; do: ClickAct | "clear" }
  | { t: "draft"; text: string }
  /** Take samples, of everything or of one sound by its name. Or play one back, the last if none is named. */
  | { t: "sample"; do: "start"; name?: string }
  | { t: "sample"; do: "play"; id?: string }
  | { t: "sample"; do: "stop" };

/** An app that holds a call, to the server. Its microphone's sound comes beside these, as 16 kHz 16-bit mono. */
export type FromApp =
  | { type: "start"; version?: number }
  /** What came of a `work`. It is read out unless `speak` is false. */
  | {
      type: "result";
      id: string;
      text: string;
      speak?: boolean;
      outcome?: "answered" | "failed" | "slow";
    }
  /** The answer to a request that was "slow" before. */
  | { type: "earlier"; request: string; text: string; speak?: boolean };
/** And back. The voice comes beside these, as 24 kHz 16-bit mono. */
export type ToApp =
  /** `filter` is false when the microphone should come as it is. */
  | { type: "ready"; filter: boolean }
  | { type: "heard" | "said"; text: string }
  /** Stop what is playing. */
  | { type: "cut" }
  /** A request for the first mate. */
  | { type: "work"; id: string; request: string }
  /** You hung up. */
  | { type: "end" };

/** One that `needs` a list counts only while one is being read. */
export type Command = {
  id: string;
  say: string[];
  does: string;
  /** The part of the spoken help that lists it. */
  category: string;
  needs?: "list";
};
/** A program of yours that a command runs. */
export type Program = {
  say: string[];
  does: string;
  command: string[];
  /** "list" when it prints a JSON array of { title, description }. */
  reads?: "list";
  /** What follows the count: "tasks are open". */
  start?: string;
  /** Said when the list is empty. */
  none?: string;
  /** Said when it went well, in place of what it printed. */
  done?: string;
};

export type NoteKind = "suggestion" | "expectation" | "dissatisfied";
export type Note = {
  id: string;
  at: string;
  status: string;
  type: NoteKind;
  word: string;
  text: string;
  said: string;
  context?: unknown;
};
export type NoteList = {
  kinds: { type: NoteKind; say: string[]; does: string }[];
  notes: Note[];
};

/** Talking with clicks: where you are, what can be done there, and the sound for each part you play. */
export type ClickState = "idle" | "dictating" | "review";
export type ClickAct = "start" | "stop" | "submit" | "next" | "previous" | "repeat";
/** The names that the detector gives a sound. The first is the one shown. */
export type Sounds = { start: string[]; stop: string[]; repeat: string[] };
/** What the page is told of it: whether sounds are listened for, and which. */
export type ClickSetup = { detector: boolean; sounds: Sounds };

/** Something that was not understood, with what you did in the half minute after it. */
export type Miss = {
  id: string;
  at: string;
  kind: "dropped" | "not a command" | "close to a command" | "almost a sound";
  /** The words, or the name of the sound. */
  heard: string;
  why?: string;
  closest?: { say: string; score: number };
  prob?: number;
  setup: { brain: Answerer; model?: string; listen: "open" | "clicks" };
  /** Whether its sound was kept. */
  clip: boolean;
  next: AfterMiss[];
};
/** `after` counts the seconds since. */
export type AfterMiss = {
  said?: string;
  sound?: string;
  button?: string;
  became?: string;
  after: number;
};
