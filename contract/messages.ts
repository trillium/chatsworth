// What the page and the server say to each other during a call.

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
};

/** What a brain is doing until its words come. */
export type Phase = "line" | "loading" | "asked" | "reading" | "thinking" | "writing";

export type BrainId = "claude" | "local" | "tiny" | "echo";
/** What answers: a brain, or in Deterministic nothing but the listed commands. */
export type Answerer = BrainId | "strict";
export type Brains = Record<BrainId, { name: string; models: string[]; marks?: boolean }>;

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

export type ToPage =
  | Packet
  | { t: "note"; kind: string; text: string }
  | { t: "ready"; brain: string; ms: number }
  /** Whether this carries on the chat that the page left. It comes before the brain. */
  | { t: "chat"; kept: boolean }
  | { t: "brain"; label: string; brain: Answerer; model?: string }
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
  | { t: "heard" | "said"; text: string }
  | { t: "tone"; kind?: ClickAct }
  | { t: "clicks"; state: ClickState; draft: string; writing: boolean }
  | { t: "noise"; name: string; near: boolean; power?: number; prob?: number; did?: ClickAct }
  | { t: "cut" | "noted" | "miss" | "ended" };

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
  | { t: "press"; do: ClickAct | "clear" }
  | { t: "draft"; text: string };

/** One that `needs` a list counts only while one is being read. */
export type Command = { id: string; say: string[]; does: string; needs?: "list" };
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
export type ClickAct = "start" | "stop" | "submit" | "next" | "previous";
/** The names that the detector gives a sound. The first is the one shown. */
export type Sounds = { start: string[]; stop: string[]; back: string[] };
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
