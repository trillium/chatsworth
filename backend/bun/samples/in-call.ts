// Samples during a call: what your words and the page's buttons do with them, and a round played back to you.
import type { Command, ToPage, ToServer } from "../../../contract/messages.ts";
import type { Tone } from "../../../contract/tones.ts";
import { config } from "../config.ts";
import { enough, meant } from "./plan.ts";
import { takeRounds } from "./rounds.ts";
import { keepSample, needsNow, readSamples, saveSample, soundOf, wantedNow } from "./store.ts";
import { runs, train, trainingNow } from "./trainer.ts";
import { endsSampling, type SampleCommand, samplesFor } from "./words.ts";

const TAIL_MS = 1500; // after a round was played, in which words may still be the ones in it

type Call = {
  /** Reads something out. */
  tell: (text: string) => void;
  /** Plays 24 kHz sound on your device. */
  play: (pcm: Buffer) => void;
  /** Silences what is playing. */
  hush: () => void;
  /** Drops what a brain is still working on. */
  clear: () => void;
  voice: () => boolean;
  writing: () => boolean;
  tone: (kind: Tone) => void;
  send: (m: ToPage) => void;
};

/** 16 kHz sound at 24 kHz, as the page plays it. */
export function faster(pcm: Buffer): Buffer {
  const from = pcm.length / 2;
  const out = Buffer.alloc(Math.floor(from * 1.5) * 2);
  for (let i = 0; i < out.length / 2; i++) {
    const at = i / 1.5;
    const one = Math.floor(at);
    const here = pcm.readInt16LE(one * 2);
    const next = one + 1 < from ? pcm.readInt16LE((one + 1) * 2) : here;
    out.writeInt16LE(Math.round(here + (next - here) * (at - one)), i * 2);
  }
  return out;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** What each sound still needs and how the training goes, to read out. */
async function status() {
  const open = needsNow().filter((need) => !enough(need));
  const short = open.map(({ name, have, need }) => `${name}, ${Math.ceil(need - have)} seconds`);
  const lines = [short.length ? `Still needed: ${short.join("; ")}.` : "Every sound has enough."];
  const training = await trainingNow();
  if (runs(training)) lines.push(`A model is being trained. ${training?.message ?? ""}`.trim());
  if (training?.state === "failed") lines.push(`The last training failed. ${training.message}`);
  if (training?.state === "done")
    lines.push(
      training.accuracy === undefined
        ? "The last training is done."
        : `The last training is done. The model was right ${Math.round(training.accuracy * 100)} percent of the time.`,
    );
  return lines.join(" ");
}

export function makeSampling(call: Call) {
  let rounds: ReturnType<typeof takeRounds> | undefined;
  let playsUntil = 0;
  const on = () => Boolean(rounds) || Date.now() < playsUntil;

  function stop(text = "") {
    rounds?.stop(text);
    rounds = undefined;
    playsUntil = 0;
  }
  function start(name?: string) {
    stop();
    call.clear();
    const only = name === undefined ? undefined : meant(name, wantedNow());
    rounds = takeRounds({
      ...call,
      only,
      seconds: config.samples.seconds,
      wanted: wantedNow,
      samples: readSamples,
      save: saveSample,
      over: () => {
        rounds = undefined;
      },
    });
  }
  function play(id = readSamples()[0]?.id) {
    const sound = id && soundOf(id);
    if (!sound) return call.tell("There is no sample yet.");
    stop();
    call.hush();
    call.clear();
    const pcm = faster(sound);
    playsUntil = Date.now() + pcm.length / 48 + TAIL_MS;
    call.play(pcm);
  }
  function drop() {
    const last = readSamples()[0];
    if (!last) return call.tell("There is no sample yet.");
    keepSample(last.id, false);
    call.send({ t: "sampled" });
    call.tell(`Dropped the last round of ${last.name}.`);
  }
  const later = (work: Promise<string>) =>
    void work.catch((error) => `That did not work. ${messageOf(error)}`).then(call.tell);

  return {
    on,
    stop,
    /** A piece of the microphone. */
    audio: (pcm: Buffer) => rounds?.audio(pcm),
    /** Whether these words, begun at this time, belong to a round, or end them. No brain hears either. */
    takes(text: string, began: number) {
      if (!on()) return false;
      if (endsSampling(text) || /^stop\W*$/i.test(text)) {
        const taking = Boolean(rounds);
        const spoiled = rounds?.during(began); // it has these very words in it
        if (spoiled) keepSample(spoiled, false);
        stop("Stopped.");
        call.send({ t: "sampled" });
        call.hush();
        if (taking) call.tell("Stopped. What came through is kept.");
      }
      return true;
    },
    obey(command: SampleCommand) {
      if (command.id === "samples start") return start();
      if (command.id === "samples one") return start(command.name ?? "");
      if (command.id === "samples stop") return call.tell("No samples are being taken.");
      if (command.id === "samples play") return play();
      if (command.id === "samples drop") return drop();
      if (command.id === "samples status") return later(status());
      later(
        train().then(({ labels }) => {
          call.send({ t: "sampled" });
          const mine = labels.filter((label) => !/^(background_noise|silence)/.test(label));
          const names = mine.map((label) => label.replaceAll("_", " ")).join(", ");
          return `Training has begun, on ${names}. Say sample status to hear how it goes.`;
        }),
      );
    },
    /** A button on the page. */
    press(m: Extract<ToServer, { t: "sample" }>) {
      if (m.do === "start") start(m.name);
      if (m.do === "play") play(m.id);
      if (m.do !== "stop" || !on()) return;
      stop("Stopped.");
      call.hush();
    },
  };
}
export const isSample = (command: Command): command is SampleCommand =>
  command.id.startsWith("samples ");
export { samplesFor };
