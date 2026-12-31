// What each sound does, which depends on where you are: idle, dictating, or looking over a draft.
import type { ClickAct, ClickState, Sounds } from "../../contract/messages.ts";

/** Seconds in which a sound made twice counts as a pair. Short, so that going back twice is not one. */
export const PAIR = 0.7;
const SETTLE = 0.5; // seconds in which the same sound is ignored after it counted

type Rule = {
  sound: keyof Sounds;
  times: number;
  from: ClickState;
  to: ClickState;
  act: ClickAct;
};
const RULES: Rule[] = [
  { sound: "start", times: 2, from: "idle", to: "dictating", act: "start" },
  { sound: "stop", times: 1, from: "dictating", to: "review", act: "stop" },
  { sound: "start", times: 2, from: "review", to: "dictating", act: "start" }, // adds to the draft
  { sound: "stop", times: 1, from: "review", to: "idle", act: "submit" },
  { sound: "stop", times: 1, from: "idle", to: "idle", act: "next" },
  { sound: "start", times: 1, from: "idle", to: "idle", act: "previous" },
  { sound: "start", times: 1, from: "review", to: "review", act: "previous" },
  { sound: "repeat", times: 1, from: "idle", to: "idle", act: "repeat" },
  { sound: "repeat", times: 1, from: "review", to: "review", act: "repeat" },
];

/** Without dictation, in a hands-free call, the sounds only move between the parts of a reply. */
export function makeRules(sounds: Sounds, start: ClickState = "idle", dictates = true) {
  const rules = dictates ? RULES : RULES.filter((r) => r.from === "idle" && r.to === "idle");
  let state = start;
  let heard: Partial<Record<keyof Sounds, number[]>> = {};
  const settled: Partial<Record<keyof Sounds, number>> = {};
  const roles = Object.keys(sounds) as (keyof Sounds)[];
  const run = (rule?: Rule) => {
    if (!rule) return undefined;
    state = rule.to;
    // A sound that also counts in pairs is remembered, so that a second one can complete the pair.
    const paired = rules.some((r) => r.times === 2 && r.from === state && r.sound === rule.sound);
    heard = rule.times === 1 && paired ? { [rule.sound]: heard[rule.sound] } : {};
    return rule.act;
  };
  return {
    state: () => state,
    /** What a sound at this second does, if anything. */
    hear(name: string, at: number) {
      const sound = roles.find((role) => sounds[role].includes(name));
      if (!sound) return undefined;
      const recent = [...(heard[sound] ?? []).filter((t) => at - t <= PAIR), at];
      heard[sound] = recent;
      const fits = rules.filter(
        (r) => r.from === state && r.sound === sound && recent.length >= r.times,
      );
      const rule =
        fits.find((r) => r.times === 2) ?? (at < (settled[sound] ?? 0) ? undefined : fits[0]);
      if (rule) settled[sound] = at + SETTLE;
      return run(rule);
    },
    /** Whether that sound could do anything here. */
    matters: (name: string) =>
      rules.some((r) => r.from === state && sounds[r.sound].includes(name)),
    /** The same by a button, when that act fits here. */
    press: (act: ClickAct) => run(rules.find((r) => r.from === state && r.act === act)),
    reset() {
      state = "idle";
      heard = {};
    },
  };
}
