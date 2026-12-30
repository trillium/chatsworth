// What each sound does, which depends on where you are: idle, dictating, or looking over a draft.
import type { ClickAct, ClickState, Sounds } from "../../contract/messages.ts";

const WITHIN = 1.5; // seconds in which a sound made twice counts as a pair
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
  { sound: "back", times: 1, from: "idle", to: "idle", act: "previous" },
];

export function makeRules(sounds: Sounds, start: ClickState = "idle") {
  let state = start;
  let heard: Partial<Record<keyof Sounds, number[]>> = {};
  const settled: Partial<Record<keyof Sounds, number>> = {};
  const roles = Object.keys(sounds) as (keyof Sounds)[];
  const run = (rule?: Rule) => {
    if (!rule) return undefined;
    heard = {};
    state = rule.to;
    return rule.act;
  };
  return {
    state: () => state,
    /** What a sound at this second does, if anything. */
    hear(name: string, at: number) {
      const sound = roles.find((role) => sounds[role].includes(name));
      if (!sound || at < (settled[sound] ?? 0)) return undefined;
      const recent = [...(heard[sound] ?? []).filter((t) => at - t <= WITHIN), at];
      heard[sound] = recent;
      const rule = RULES.find(
        (r) => r.from === state && r.sound === sound && recent.length >= r.times,
      );
      if (rule) settled[sound] = at + SETTLE;
      return run(rule);
    },
    /** Whether that sound could do anything here. */
    matters: (name: string) =>
      RULES.some((r) => r.from === state && sounds[r.sound].includes(name)),
    /** The same by a button, when that act fits here. */
    press: (act: ClickAct) => run(RULES.find((r) => r.from === state && r.act === act)),
    reset() {
      state = "idle";
      heard = {};
    },
  };
}
