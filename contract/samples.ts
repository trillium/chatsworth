// Sound samples: short rounds of one sound or of the room, recorded in a call, with how well each came through.

/** What a round is asked for. `label` is its name for a trainer: small letters, digits and "_". */
export type Wanted = { label: string; name: string; background: boolean };

/** How well a round came through. Loudness is in decibels below the loudest there is, so it is never above 0. */
export type Quality = {
  /** Seconds that went missing between the microphone and the server. */
  missing: number;
  /** The share of it that is no sound at all, not even a quiet room. */
  blank: number;
  /** The share of it that was too loud to be kept as it was. */
  clipped: number;
  loudest: number;
  /** How loud the quiet between the sounds is. */
  floor: number;
  /** How far the sounds stand out from that. */
  clear: number;
};

export type Sample = Wanted & {
  id: string;
  at: string;
  seconds: number;
  quality: Quality;
  /** Where the sound is, in milliseconds. */
  spans: [from: number, to: number][];
  /** Seconds that count toward what training needs. */
  counts: number;
  /** Why it did not come through, if it did not. */
  why?: string;
  /** Whether it goes into training. Yours to change after hearing it. */
  keep: boolean;
  /** How loud it is, 0 to 1, in a hundred steps. For drawing. */
  levels: number[];
};

/** What one sound has and needs before a model can be trained on it. */
export type Need = Wanted & { have: number; need: number; times: number; rounds: number };

/** A training, as the trainer tells it. */
export type Training = {
  id: string;
  at: string;
  labels: string[];
  state: "queued" | "training" | "packaging" | "done" | "failed" | (string & {});
  progress?: number;
  message?: string;
  model?: string;
  accuracy?: number;
  /** For each sound, the share of it that the model knew. */
  per_sound?: Record<string, number>;
};

/** `/samples.json`: the newest first. */
export type SampleBook = {
  samples: Sample[];
  needs: Need[];
  /** Whether the settings name a trainer, and what still keeps it from being asked. */
  trainer: boolean;
  waits?: string;
  training?: Training;
};

/** Where taking samples is, told to the page during a call. */
export type Sampling =
  | { t: "sampling"; on: false; text: string }
  | {
      t: "sampling";
      on: true;
      phase: "ask" | "record";
      name: string;
      text: string;
      seconds: number;
    };
