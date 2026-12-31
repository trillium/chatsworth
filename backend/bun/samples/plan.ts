// What is asked for, how much of it a model needs, and what to ask for next.
import type { Need, Sample, Wanted } from "../../../contract/samples.ts";
import { FRAME_MS } from "./measure.ts";

/** parrot.py counts the windows it hears a sound in, one every 15 ms. From 1,000 it calls that sufficient, from 2,500
 * good and from 5,000 excellent, each with a tenth more to test with. Its models are trained on good. */
const WINDOWS = 2500 * 1.1;
const SOUND = (WINDOWS * FRAME_MS) / 1000; // 41 seconds of the sound itself, without the gaps
/** Less than this of each background and a model fires on it more often. */
const BACKGROUND = 60;

/** What every model needs besides its sounds, to know what is none of them. */
export const BACKGROUNDS: Wanted[] = [
  { label: "background_noise_regular", name: "background noise", background: true },
  { label: "background_noise_talking", name: "talking", background: true },
  { label: "silence", name: "silence", background: true },
];
const ASKS: Record<string, string> = {
  background_noise_regular: "let the room sound as it normally does, without your sounds",
  background_noise_talking: "talk the way you normally do",
  silence: "stay quiet and still",
};

/** What the voice asks for. */
export const askFor = ({ label, name }: Wanted, seconds: number) =>
  `For the next ${seconds} seconds, ${ASKS[label] ?? `make the ${name} sound back to back, with a short gap between each`}.`;

export const labelOf = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
const nameOf = (label: string) => label.replace(/[-_]+/g, " ");
const sound = (name: string, label = name): Wanted => ({
  label: labelOf(label),
  name: nameOf(name),
  background: false,
});

/** The backgrounds, your own sounds, and any other that a kept sample holds. Of a sound's names, the first is
 * the one said and the last its label. */
export function wantedFrom(sounds: string[][], samples: Sample[]): Wanted[] {
  const all = [
    ...BACKGROUNDS,
    ...sounds.filter((names) => names[0]).map((names) => sound(names[0] ?? "", names.at(-1))),
    ...samples
      .filter((s) => s.keep)
      .map(({ label, name, background }) => ({ label, name, background })),
  ];
  return all.filter((one, i) => all.findIndex((other) => other.label === one.label) === i);
}

/** The one meant by a name you said: one that is known, if just one fits, or else a new sound. */
export function meant(said: string, known: Wanted[]): Wanted | undefined {
  const words = labelOf(said);
  if (!words) return undefined;
  const exact = known.find((one) => one.label === words || labelOf(one.name) === words);
  const near = known.filter((one) => `_${one.label}_`.includes(`_${words}_`));
  return exact ?? (near.length === 1 ? near[0] : sound(said));
}

export function needsOf(wanted: Wanted[], samples: Sample[]): Need[] {
  return wanted.map((one) => {
    const mine = samples.filter((s) => s.keep && s.label === one.label);
    return {
      ...one,
      have: Number(mine.reduce((sum, s) => sum + s.counts, 0).toFixed(1)),
      need: one.background ? BACKGROUND : SOUND,
      times: mine.reduce((sum, s) => sum + s.spans.length, 0),
      rounds: mine.length,
    };
  });
}
export const enough = ({ have, need }: Need) => have >= need;

/** The one that is furthest behind, but not twice the same while another waits: a mouth needs a rest. */
export function nextOf(needs: Need[], before?: string): Need | undefined {
  const open = needs.filter((one) => !enough(one));
  const others = open.filter((one) => one.label !== before);
  return (others.length ? others : open).reduce<Need | undefined>(
    (least, one) => (least && least.have / least.need <= one.have / one.need ? least : one),
    undefined,
  );
}

/** What still keeps a model from being trained, in words. Nothing when it can be. */
export function waitsFor(needs: Need[]): string | undefined {
  const short = needs.filter((one) => one.background && !enough(one));
  if (short.length) return `It still needs ${short.map((one) => one.name).join(", ")}.`;
  if (!needs.some((one) => !one.background && enough(one)))
    return "It still needs one whole sound.";
  return undefined;
}
