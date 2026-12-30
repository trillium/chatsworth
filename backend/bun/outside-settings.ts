// How a call that another app holds begins. Set on the page under Setup, and used from the next such call on.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { OutsideSettings } from "../../contract/messages.ts";
import { config } from "./config.ts";

export type Given = { [K in keyof OutsideSettings]?: unknown };

/** How such a call begins, from whatever was kept or sent. */
export function settingsFrom(given: Given): OutsideSettings {
  const { talk, rule } = (given.voices ?? {}) as { talk?: unknown; rule?: unknown };
  const voice = (name: unknown, or: string) => (/^[MF][1-5]$/.test(String(name)) ? `${name}` : or);
  return {
    brain: given.brain === "strict" ? "strict" : "mate",
    listen: given.listen === "clicks" ? "clicks" : "open",
    boost: [1, 2, 4, 8].find((n) => n === given.boost) ?? 1,
    voices: { talk: voice(talk, "F1"), rule: voice(rule, "M1") },
  };
}
export function settings() {
  try {
    return settingsFrom(JSON.parse(readFileSync(config.outside, "utf8")));
  } catch {
    return settingsFrom({}); // none kept yet
  }
}
export function keep(given: Given) {
  mkdirSync(dirname(config.outside), { recursive: true });
  const next = settingsFrom({ ...settings(), ...given });
  writeFileSync(config.outside, `${JSON.stringify(next, null, 2)}\n`);
}
